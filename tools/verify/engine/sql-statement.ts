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
  'where', 'group', 'order', 'limit', 'union', 'intersect', 'except', 'having', 'returning', 'values', 'set', 'select',
])

const METADATA_WORDS = new Set(['dbstat', 'bytecode', 'tables_used'])
const CONNECTION_COUNTERS = new Set(['changes', 'total_changes', 'last_insert_rowid'])
const CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/

/** Tokenise one SQL template. Fails closed on comments and quoted identifiers. */
function tokenizeSql(text: string): { tokens: SqlToken[] } | { reason: string } {
  if (CONTROL.test(text)) return { reason: 'control character' }
  const tokens: SqlToken[] = []
  let index = 0

  while (index < text.length) {
    const c = text.charAt(index)
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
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

  for (const [index, token] of tokens.entries()) {
    if (token.kind !== 'word') continue
    const word = token.value.toLowerCase()
    if (METADATA_WORDS.has(word) || word.startsWith('pragma_')) return { reason: word }
    if (isPunct(tokens[index + 1], '(') && (CONNECTION_COUNTERS.has(word) || word.startsWith('sqlite_'))) {
      return { reason: 'SQLite connection function: ' + word }
    }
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
  // Mark the next table position. At a grouping parenthesis the first item is a table;
  // at a subquery parenthesis the inner SELECT/WITH/VALUES supplies its own positions.
  const tableLists = new Set<number>()
  let depth = 0
  let nextTable = -1
  for (const [index, token] of tokens.entries()) {
    if (isPunct(token, '(')) {
      depth += 1
      if (index === nextTable) {
        const first = tokens[index + 1]
        if (!isWord(first, 'select') && !isWord(first, 'with') && !isWord(first, 'values')) {
          tableLists.add(depth)
          nextTable = index + 1
        }
      }
      continue
    }
    if (index === nextTable) {
      if (token.kind === 'placeholder') return { reason: 'dynamic identifier' }
      if (token.kind !== 'word' && token.kind !== 'string') return { reason: 'table position' }
      if (isPunct(tokens[index + 1], '.')) return { reason: 'schema-qualified table' }
      tables.push(token.value)
      continue
    }
    if (isPunct(token, ')')) {
      tableLists.delete(depth)
      depth -= 1
      if (depth < 0) return { reason: 'parentheses' }
      continue
    }
    if (isPunct(token, ',') && tableLists.has(depth)) nextTable = index + 1
    if (token.kind !== 'word') continue
    const word = token.value.toLowerCase()
    if (FROM_TERMINATORS.has(word) || (word === 'window' && isWord(tokens[index + 1]) &&
        isWord(tokens[index + 2], 'as') && isPunct(tokens[index + 3], '('))) {
      tableLists.delete(depth)
    }
    if (word === 'from') {
      if (isWord(tokens[index - 1], 'distinct') && (isWord(tokens[index - 2], 'is') || isWord(tokens[index - 2], 'not'))) continue
      tableLists.add(depth)
      nextTable = index + 1
    } else if (word === 'join' || word === 'into' || (word === 'on' && isCreateIndex) ||
               (word === 'in' && !isPunct(tokens[index + 1], '('))) {
      nextTable = index + 1
    } else if (word === 'update' && !isWord(tokens[index - 1], 'on') && !isWord(tokens[index - 1], 'do')) {
      nextTable = isWord(tokens[index + 1], 'or') ? index + 3 : index + 1
    } else if (word === 'table') {
      nextTable = isWord(tokens[index + 1], 'if') && isWord(tokens[index + 2], 'not') &&
        isWord(tokens[index + 3], 'exists') ? index + 4 : index + 1
    }
  }
  if (depth !== 0) return { reason: 'parentheses' }
  if (nextTable >= tokens.length) return { reason: 'table position' }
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
