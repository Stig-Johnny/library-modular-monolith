import { elementAt } from '../checked.ts'
import type { Violation } from '../gate.ts'

type SqlToken = {
  kind: 'word' | 'string' | 'number' | 'placeholder' | 'punct'
  value: string
}

type Analysis =
  | { reason: string }
  | { tables: string[]; cteNames: Set<string>; tokens: SqlToken[] }

const SQL_WORD_START = /[A-Za-z_]/
const SQL_WORD_PART = /[A-Za-z0-9_$]/
const SQL_DIGIT = /[0-9]/
const SQL_NUMBER_PART = /[0-9A-Za-z_.]/

const FROM_TERMINATORS = new Set([
  'where', 'join', 'inner', 'left', 'right', 'full', 'cross', 'natural', 'group', 'order',
  'limit', 'on', 'using', 'union', 'intersect', 'except', 'having', 'offset', 'returning',
  'values', 'set',
])

/** Tokenise one SQL template. Fails closed on comments and quoted identifiers. */
function tokenizeSql(text: string): { tokens: SqlToken[] } | { reason: string } {
  const tokens: SqlToken[] = []
  let index = 0

  while (index < text.length) {
    const c = text.charAt(index)
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f' || c === '\v') {
      index += 1
      continue
    }
    if (c === '-' && text[index + 1] === '-') return { reason: 'comment' }
    if (c === '/' && text[index + 1] === '*') return { reason: 'comment' }
    if (c === '"' || c === '`' || c === '[') return { reason: 'quoted identifier' }
    if (c === "'") {
      index += 1
      let value = ''
      let closed = false
      while (index < text.length) {
        if (text[index] === "'") {
          if (text[index + 1] === "'") {
            value += "'"
            index += 2
            continue
          }
          index += 1
          closed = true
          break
        }
        value += text.charAt(index)
        index += 1
      }
      if (!closed) return { reason: 'statement' }
      // G4's backstop reads a quoted table name, so keep the literal's text.
      tokens.push({ kind: 'string', value })
      continue
    }
    if (c === '?') {
      tokens.push({ kind: 'placeholder', value: '?' })
      index += 1
      continue
    }
    if (SQL_WORD_START.test(c)) {
      let value = ''
      while (index < text.length && SQL_WORD_PART.test(text.charAt(index))) {
        value += text.charAt(index)
        index += 1
      }
      tokens.push({ kind: 'word', value })
      continue
    }
    if (SQL_DIGIT.test(c)) {
      let value = ''
      while (index < text.length && SQL_NUMBER_PART.test(text.charAt(index))) {
        value += text.charAt(index)
        index += 1
      }
      tokens.push({ kind: 'number', value })
      continue
    }
    tokens.push({ kind: 'punct', value: c })
    index += 1
  }

  return { tokens }
}

function isWord(token: SqlToken | undefined, value?: string): boolean {
  return (
    token !== undefined &&
    token.kind === 'word' &&
    (value === undefined || token.value.toLowerCase() === value)
  )
}

function isPunct(token: SqlToken | undefined, value: string): boolean {
  return token !== undefined && token.kind === 'punct' && token.value === value
}

/** Index just after the parenthesis matching the one at open, or -1. */
function skipParens(tokens: SqlToken[], open: number): number {
  let depth = 0
  for (let index = open; index < tokens.length; index += 1) {
    if (isPunct(tokens[index], '(')) depth += 1
    else if (isPunct(tokens[index], ')')) {
      depth -= 1
      if (depth === 0) return index + 1
    }
  }
  return -1
}

/** Read the names defined by a leading WITH clause. */
function readCteNames(tokens: SqlToken[]): Set<string> {
  const names = new Set<string>()
  let index = tokens.findIndex((token) => isWord(token, 'with')) + 1
  if (index === 0) return names
  if (isWord(tokens[index], 'recursive')) index += 1

  while (index < tokens.length) {
    const name = elementAt(tokens, index)
    if (!isWord(name)) break
    let next = index + 1
    if (isPunct(tokens[next], '(')) {
      const afterColumns = skipParens(tokens, next)
      if (afterColumns === -1) break
      next = afterColumns
    }
    if (!isWord(tokens[next], 'as') || !isPunct(tokens[next + 1], '(')) break
    names.add(name.value.toLowerCase())
    const end = skipParens(tokens, next + 1)
    if (end === -1) break
    index = end
    if (isPunct(tokens[index], ',')) {
      index += 1
      continue
    }
    break
  }

  return names
}

const CREATE_WORDS = (tokens: SqlToken[]): string[] =>
  tokens.filter((token) => token.kind === 'word').map((token) => token.value.toLowerCase())

/** Analyse one SQL statement. Returns the tables it names or the reason it cannot be analysed. */
function analyseSql(text: string): Analysis {
  // Template text is raw: a backslash would change the SQL at runtime, so it cannot be analysed.
  if (text.includes('\\')) return { reason: 'backslash' }

  const tokenized = tokenizeSql(text)
  if ('reason' in tokenized) return tokenized
  const tokens = tokenized.tokens

  for (const token of tokens) {
    if (token.kind !== 'word') continue
    const word = token.value.toLowerCase()
    if (word === 'attach' || word === 'detach' || word === 'pragma') {
      return { reason: word.toUpperCase() }
    }
    if (word === 'load_extension') return { reason: 'load_extension' }
  }

  const words = CREATE_WORDS(tokens)
  const first = words[0]
  let isCreateIndex = false
  if (first === 'select' || first === 'insert' || first === 'update' || first === 'delete' || first === 'with') {
    // allowed
  } else if (first === 'create') {
    if (words[1] === 'table') {
      // allowed
    } else if (words[1] === 'index') {
      isCreateIndex = true
    } else if (words[1] === 'unique' && words[2] === 'index') {
      isCreateIndex = true
    } else {
      return { reason: 'statement' }
    }
  } else {
    return { reason: 'statement' }
  }

  for (let index = 0; index < tokens.length; index += 1) {
    if (isPunct(tokens[index], ';') && index + 1 < tokens.length) {
      return { reason: 'more than one statement' }
    }
  }

  const cteNames = first === 'with' ? readCteNames(tokens) : new Set<string>()
  const tables: string[] = []
  let dynamic = false

  const takeName = (token: SqlToken | undefined): string | null => {
    if (token === undefined) return null
    if (token.kind === 'placeholder') {
      dynamic = true
      return null
    }
    return token.kind === 'word' ? token.value : null
  }

  // Read a FROM list, stopping at a subquery so the outer scan still finds its own FROM.
  const readFromList = (start: number): number => {
    let index = start
    while (index < tokens.length) {
      const token = elementAt(tokens, index)
      if (isPunct(token, '(')) return index - 1
      if (token.kind !== 'word' && token.kind !== 'placeholder') return index - 1
      const name = takeName(token)
      if (name !== null) tables.push(name)
      index += 1

      if (index < tokens.length) {
        const next = elementAt(tokens, index)
        if (isWord(next, 'as')) {
          index += 1
          if (index < tokens.length && elementAt(tokens, index).kind === 'word') index += 1
        } else if (isWord(next) && !FROM_TERMINATORS.has(next.value.toLowerCase())) {
          index += 1
        }
      }

      if (isPunct(tokens[index], ',')) {
        index += 1
        continue
      }
      return index - 1
    }
    return index - 1
  }

  for (let index = 0; index < tokens.length; index += 1) {
    const token = elementAt(tokens, index)
    if (token.kind !== 'word') continue
    const word = token.value.toLowerCase()

    if (word === 'from') {
      index = readFromList(index + 1)
    } else if (word === 'join') {
      const name = takeName(tokens[index + 1])
      if (name !== null) tables.push(name)
    } else if (word === 'into') {
      const name = takeName(tokens[index + 1])
      if (name !== null) tables.push(name)
    } else if (word === 'update') {
      // Review fix: the UPDATE of an upsert ("ON CONFLICT ... DO UPDATE SET") names no table.
      if (!isWord(tokens[index - 1], 'on') && !isWord(tokens[index - 1], 'do')) {
        const name = takeName(tokens[index + 1])
        if (name !== null) tables.push(name)
      }
    } else if (word === 'table') {
      let next = index + 1
      if (isWord(tokens[next], 'if')) next += 1
      if (isWord(tokens[next], 'not')) next += 1
      if (isWord(tokens[next], 'exists')) next += 1
      const name = takeName(tokens[next])
      if (name !== null) tables.push(name)
    } else if (word === 'on' && isCreateIndex) {
      const name = takeName(tokens[index + 1])
      if (name !== null) tables.push(name)
    }
  }

  if (dynamic) return { reason: 'dynamic identifier' }
  return { tables, cteNames, tokens }
}

/** SQL grammar and ownership checks are shared by both readers. Each reader computes its own grant set. */
export function checkOwnedStatement(
  text: string, owner: string, file: string, line: number, ownTables: Set<string>,
  tableOwner: Map<string, string>, violations: Violation[], dataDiagram: string,
): void {
  const analysis = analyseSql(text)
  if ('reason' in analysis) {
    violations.push({
      gate: 'G4',
      rule: 'G4-sql-unreadable',
      file,
      line,
      message: `SQL G4 cannot analyse (${analysis.reason})`,
    })
    return
  }

  for (const name of analysis.cteNames) {
    if (tableOwner.has(name)) {
      violations.push({
        gate: 'G4',
        rule: 'G4-table-owner',
        file,
        line,
        message: `CTE may not shadow a table: ${name}`,
      })
    }
  }

  const reported = new Set<string>()

  const report = (name: string): void => {
    const other = tableOwner.get(name)
    if (other !== undefined && other !== owner) {
      violations.push({
        gate: 'G4',
        rule: 'G4-table-owner',
        file,
        line,
        message: `table of another owner: ${name} (owned by ${other})`,
      })
    } else {
      violations.push({
        gate: 'G4',
        rule: 'G4-table-owner',
        file,
        line,
        message: `table not in ${dataDiagram}: ${name}`,
      })
    }
  }

  for (const table of analysis.tables) {
    const name = table.toLowerCase()
    if (reported.has(name)) continue
    if (analysis.cteNames.has(name)) continue
    if (ownTables.has(name)) continue
    report(name)
    reported.add(name)
  }

  // Backstop for positions the extractor does not read: any word or quoted string that names a
  // table in data, or any sqlite_ name, must belong to the same owner.
  for (const token of analysis.tokens) {
    if (token.kind !== 'word' && token.kind !== 'string') continue
    const name = token.value.toLowerCase()
    if (reported.has(name)) continue
    if (name.startsWith('sqlite_')) {
      if (ownTables.has(name)) continue
      violations.push({
        gate: 'G4',
        rule: 'G4-table-owner',
        file,
        line,
        message: `table not in ${dataDiagram}: ${name}`,
      })
      reported.add(name)
      continue
    }
    if (!tableOwner.has(name)) continue
    if (ownTables.has(name)) continue
    report(name)
    reported.add(name)
  }
}
