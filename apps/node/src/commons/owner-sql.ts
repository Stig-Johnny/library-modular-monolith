import type { Row, SqlValue, Statement } from './statement.ts'

type SqlResult = {
  rows: Row[]
  changes: number
}

export type OwnerSql = {
  sql(strings: TemplateStringsArray, ...values: SqlValue[]): SqlResult
}

export class SqlCapabilityError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SqlCapabilityError'
  }
}

type SqlToken = {
  kind: 'word' | 'string' | 'number' | 'placeholder' | 'punct'
  value: string
}

const BACKSLASH = String.fromCharCode(92)

function isWordStart(character: string): boolean {
  return (
    (character >= 'A' && character <= 'Z') ||
    (character >= 'a' && character <= 'z') ||
    character === '_'
  )
}

function isWordPart(character: string): boolean {
  return (
    isWordStart(character) ||
    (character >= '0' && character <= '9') ||
    character === '$'
  )
}

function isDigit(character: string): boolean {
  return character >= '0' && character <= '9'
}

function isNumberPart(character: string): boolean {
  return isDigit(character) || isWordPart(character) || character === '.'
}

function isSpace(character: string): boolean {
  return character === ' ' || character === '\t' || character === '\n' || character === '\r'
}

function tokenize(text: string): SqlToken[] {
  if (text.includes(BACKSLASH)) {
    throw new SqlCapabilityError('cannot analyse: backslash')
  }

  for (const character of text) {
    const code = character.charCodeAt(0)
    if ((code < 32 && !isSpace(character)) || code === 127) throw new SqlCapabilityError('cannot analyse: control character')
  }
  const tokens: SqlToken[] = []
  let index = 0

  while (index < text.length) {
    const character = text.charAt(index)

    if (isSpace(character)) {
      index += 1
      continue
    }
    if (character === '-' && text[index + 1] === '-') {
      throw new SqlCapabilityError('cannot analyse: comment')
    }
    if (character === '/' && text[index + 1] === '*') {
      throw new SqlCapabilityError('cannot analyse: comment')
    }
    if (character === '"' || character === '`' || character === '[') {
      throw new SqlCapabilityError('cannot analyse: quoted identifier')
    }
    if (character === "'") {
      index += 1
      let value = ''
      let closed = false
      while (index < text.length) {
        const current = text.charAt(index)
        if (current === "'") {
          if (text[index + 1] === "'") {
            value += "'"
            index += 2
            continue
          }
          index += 1
          closed = true
          break
        }
        value += current
        index += 1
      }
      if (!closed) throw new SqlCapabilityError('cannot analyse: statement')
      tokens.push({ kind: 'string', value })
      continue
    }
    if (character === '?') {
      tokens.push({ kind: 'placeholder', value: '?' })
      index += 1
      continue
    }
    if (isWordStart(character)) {
      let value = ''
      while (index < text.length && isWordPart(text.charAt(index))) {
        value += text[index]
        index += 1
      }
      tokens.push({ kind: 'word', value })
      continue
    }
    if (isDigit(character)) {
      let value = ''
      while (index < text.length && isNumberPart(text.charAt(index))) {
        value += text[index]
        index += 1
      }
      tokens.push({ kind: 'number', value })
      continue
    }
    // Second security review: SQLite reads :x, @x, $x and #x (also with non-ASCII names) as
    // parameters, so these characters are refused outside string literals; values enter only
    // through ${}. Non-ASCII is refused there too.
    if (character === ':' || character === '@' || character === '$' || character === '#') {
      throw new SqlCapabilityError('values only through ${}: parameter in the text')
    }
    if (character.charCodeAt(0) > 126) {
      throw new SqlCapabilityError('cannot analyse: character outside ASCII')
    }
    tokens.push({ kind: 'punct', value: character })
    index += 1
  }

  return tokens
}

function wordsIn(text: string): string[] {
  const words: string[] = []
  let index = 0
  while (index < text.length) {
    if (!isWordStart(text.charAt(index))) {
      index += 1
      continue
    }
    let word = ''
    while (index < text.length && isWordPart(text.charAt(index))) {
      word += text[index]
      index += 1
    }
    words.push(word)
  }
  return words
}

function checkBannedWord(word: string): void {
  const lower = word.toLowerCase()
  if (lower === 'attach') throw new SqlCapabilityError('statement may not use ATTACH')
  // Third security review, as a backstop: the schema-reading virtual tables and functions.
  if (lower === 'dbstat' || lower === 'bytecode' || lower === 'tables_used') {
    throw new SqlCapabilityError(`statement may not use ${lower}`)
  }
  // Second security review: INSERT OR ROLLBACK ends the caller's transaction.
  if (lower === 'rollback') throw new SqlCapabilityError('statement may not use ROLLBACK')
  if (lower === 'detach') throw new SqlCapabilityError('statement may not use DETACH')
  // Lead review: table-valued pragma functions (pragma_table_list, ...) read the schema too.
  if (lower === 'pragma' || lower.startsWith('pragma_')) {
    throw new SqlCapabilityError('statement may not use PRAGMA')
  }
  if (lower === 'load_extension') {
    throw new SqlCapabilityError('statement may not use load_extension')
  }
}

function isPunctuation(token: SqlToken | undefined, value: string): boolean {
  return token !== undefined && token.kind === 'punct' && token.value === value
}

function isWord(token: SqlToken | undefined, value?: string): boolean {
  return (
    token !== undefined &&
    token.kind === 'word' &&
    (value === undefined || token.value.toLowerCase() === value)
  )
}

function skipParens(tokens: readonly SqlToken[], open: number): number {
  let depth = 0
  for (let index = open; index < tokens.length; index += 1) {
    if (isPunctuation(tokens[index], '(')) depth += 1
    else if (isPunctuation(tokens[index], ')')) {
      depth -= 1
      if (depth === 0) return index + 1
    }
  }
  return -1
}

function readWithNames(tokens: readonly SqlToken[]): string[] {
  const names: string[] = []
  let index = 1
  if (isWord(tokens[index], 'recursive')) index += 1

  while (index < tokens.length) {
    const name = tokens[index]
    if (name === undefined || !isWord(name)) break
    let next = index + 1
    if (isPunctuation(tokens[next], '(')) {
      const afterColumns = skipParens(tokens, next)
      if (afterColumns === -1) break
      next = afterColumns
    }
    if (!isWord(tokens[next], 'as')) break
    let open = next + 1
    // AS [NOT] MATERIALIZED (
    if (isWord(tokens[open], 'not') && isWord(tokens[open + 1], 'materialized')) open += 2
    else if (isWord(tokens[open], 'materialized')) open += 1
    if (!isPunctuation(tokens[open], '(')) break
    names.push(name.value.toLowerCase())
    const end = skipParens(tokens, open)
    if (end === -1) break
    index = end
    if (isPunctuation(tokens[index], ',')) {
      index += 1
      continue
    }
    break
  }

  return names
}

function lowerSet(names: readonly string[]): Set<string> {
  const result = new Set<string>()
  for (const name of names) result.add(name.toLowerCase())
  return result
}

const FROM_LIST_ENDS = new Set([
  'where', 'group', 'order', 'limit', 'having', 'union', 'except', 'intersect',
  'returning', 'set', 'values', 'select',
])

/**
 * Second security review: G4 checks the name in every table position, and so must the run time.
 * A name after FROM, JOIN, INTO, UPDATE or IN, or after a comma in a FROM list, must be one of the
 * owner's tables or a WITH name. Unknown names (dbstat, a table-valued function), schema-qualified
 * names and a function call in a table position are refused.
 */
function checkTablePositions(
  tokens: readonly SqlToken[],
  owner: string,
  ownTables: ReadonlySet<string>,
  cteNames: ReadonlySet<string>,
): void {
  let depth = 0
  const fromList = new Set<number>()
  // True when the next token stands in a table position.
  let expect = false
  // Fourth security review: SQLite never resolves a write target (INSERT INTO, UPDATE,
  // DELETE FROM) to a WITH name; it writes the real table of that name. A target must be the
  // owner's own table.
  let target = false
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token === undefined) continue

    if (expect) {
      expect = false
      const isTarget = target
      target = false
      if (isPunctuation(token, '(')) {
        depth += 1
        // Third security review: ( after a table position is a subquery only when SELECT, WITH
        // or VALUES follows. Otherwise it groups table names (FROM (t), FROM (a, b)), and the
        // names inside are table positions too.
        const inner = tokens[index + 1]
        if (isWord(inner, 'select') || isWord(inner, 'with') || isWord(inner, 'values')) continue
        fromList.add(depth)
        expect = true
        continue
      }
      if (token.kind !== 'word' && token.kind !== 'string') {
        throw new SqlCapabilityError('cannot analyse: table position')
      }
      if (isPunctuation(tokens[index + 1], '.')) {
        throw new SqlCapabilityError(`schema-qualified name not allowed: ${token.value}`)
      }
      const lower = token.value.toLowerCase()
      if (ownTables.has(lower) || (!isTarget && cteNames.has(lower))) continue
      // An owner's table may be followed by a column list (INSERT INTO t (a, b)); any other name
      // followed by ( is a table-valued function.
      if (isPunctuation(tokens[index + 1], '(')) {
        throw new SqlCapabilityError(`table-valued function not allowed: ${token.value}`)
      }
      throw new SqlCapabilityError(`table not owned by ${owner}: ${lower}`)
    }

    if (isPunctuation(token, '(')) {
      depth += 1
      continue
    }
    if (isPunctuation(token, ')')) {
      fromList.delete(depth)
      depth -= 1
      continue
    }
    if (isPunctuation(token, ',')) {
      if (fromList.has(depth)) expect = true
      continue
    }
    if (token.kind !== 'word') continue

    const word = token.value.toLowerCase()
    const previous = tokens[index - 1]
    if (word === 'window') {
      // Third security review: WINDOW is not reserved, so it can be an alias. Only the clause
      // WINDOW <name> AS ( ends a FROM list.
      if (isWord(tokens[index + 1]) && isWord(tokens[index + 2], 'as') && isPunctuation(tokens[index + 3], '(')) {
        fromList.delete(depth)
      }
      continue
    }
    if (FROM_LIST_ENDS.has(word)) fromList.delete(depth)
    if (word === 'from') {
      // a IS [NOT] DISTINCT FROM b compares values; it names no table.
      const before = tokens[index - 2]
      if (isWord(previous, 'distinct') && (isWord(before, 'is') || isWord(before, 'not'))) continue
      fromList.add(depth)
      expect = true
      target = isWord(previous, 'delete')
    } else if (word === 'join') {
      expect = true
    } else if (word === 'into') {
      expect = true
      target = true
    } else if (word === 'update') {
      // ON CONFLICT ... DO UPDATE SET updates the row in hand; it names no table (as in G4).
      if (isWord(previous, 'do')) continue
      // UPDATE OR <conflict> name
      if (isWord(tokens[index + 1], 'or')) index += 2
      expect = true
      target = true
    } else if (word === 'in') {
      if (!isPunctuation(tokens[index + 1], '(')) expect = true
    }
  }
  if (expect) throw new SqlCapabilityError('cannot analyse: table position')
}

function checkSql(
  text: string,
  owner: string,
  ownTables: ReadonlySet<string>,
  allTables: ReadonlySet<string>,
): string {
  const tokens = tokenize(text)

  for (const [index, token] of tokens.entries()) {
    if (token.kind === 'word') {
      const word = token.value.toLowerCase()
      if (isPunctuation(tokens[index + 1], '(') && ['changes', 'total_changes', 'last_insert_rowid'].includes(word)) {
        throw new SqlCapabilityError('statement may not read connection counter: ' + word)
      }
      checkBannedWord(token.value)
    } else if (token.kind === 'string') {
      for (const word of wordsIn(token.value)) checkBannedWord(word)
    }
  }

  for (const token of tokens) {
    if (isPunctuation(token, ';')) {
      throw new SqlCapabilityError('cannot analyse: semicolon')
    }
  }

  const first = tokens[0]
  const allowed = ['select', 'insert', 'update', 'delete', 'with']
  if (first === undefined || first.kind !== 'word' || !allowed.includes(first.value.toLowerCase())) {
    throw new SqlCapabilityError(
      'statement must start with SELECT, INSERT, UPDATE, DELETE or WITH',
    )
  }
  const firstWord = first.value.toLowerCase()

  const cteNames = new Set<string>()
  if (firstWord === 'with') {
    for (const name of readWithNames(tokens)) {
      if (allTables.has(name)) {
        throw new SqlCapabilityError(`WITH name shadows a table: ${name}`)
      }
      cteNames.add(name)
    }
  }

  checkTablePositions(tokens, owner, ownTables, cteNames)

  for (const token of tokens) {
    // Lead review: SQLite reads a single-quoted string in a table position as the table
    // (SELECT * FROM 'patrons'), so a string naming a table is checked like a word, as G4 does.
    if (token.kind !== 'word' && token.kind !== 'string') continue
    const name = token.value.toLowerCase()
    if (token.kind === 'string' && !name.startsWith('sqlite_') && !allTables.has(name)) continue
    if (name.startsWith('sqlite_')) {
      if (!ownTables.has(name)) {
        throw new SqlCapabilityError(`table not owned by ${owner}: ${name}`)
      }
      continue
    }
    if (!allTables.has(name)) continue
    if (ownTables.has(name)) continue
    if (cteNames.has(name)) continue
    throw new SqlCapabilityError(`table not owned by ${owner}: ${name}`)
  }

  return firstWord
}

function joinText(strings: TemplateStringsArray): string {
  // Lead review: only a real template object (frozen, with raw strings) is accepted, so sql()
  // cannot be called with an array built at run time.
  if (
    !Array.isArray(strings) ||
    !Array.isArray(strings.raw) ||
    !Object.isFrozen(strings) ||
    !Object.isFrozen(strings.raw)
  ) {
    throw new SqlCapabilityError('sql must be used as a tagged template')
  }
  // Second security review: index the parts (a custom iterator could hide one), require strings,
  // and refuse a digit right after a value, which would turn ? into a numbered ?1.
  for (let index = 0; index < strings.length; index += 1) {
    const part: unknown = strings[index]
    if (typeof part !== 'string') {
      throw new SqlCapabilityError('sql must be used as a tagged template')
    }
    if (part.includes('?')) {
      throw new SqlCapabilityError('values only through ${}: ? in the text')
    }
    if (index > 0 && part.length > 0 && isDigit(part.charAt(0))) {
      throw new SqlCapabilityError('values only through ${}: digit right after a value')
    }
  }
  let text = strings[0]
  for (let index = 1; index < strings.length; index += 1) {
    text += '?' + strings[index]
  }
  return text
}

export function createOwnerSql(options: {
  owner: string
  ownTables: readonly string[]
  allTables: readonly string[]
  prepareChecked: (checkedSql: string) => Statement
}): OwnerSql {
  const ownTables = lowerSet(options.ownTables)
  const allTables = lowerSet(options.allTables)

  return {
    sql(strings: TemplateStringsArray, ...values: SqlValue[]): SqlResult {
      const text = joinText(strings)
      if (values.length !== strings.length - 1) {
        throw new SqlCapabilityError('sql must be used as a tagged template')
      }
      const firstWord = checkSql(text, options.owner, ownTables, allTables)
      const statement = options.prepareChecked(text)
      if (firstWord === 'select' || firstWord === 'with') {
        return { rows: statement.all(...values), changes: 0 }
      }
      const result = statement.run(...values)
      return { rows: [], changes: Number(result.changes) }
    },
  }
}
