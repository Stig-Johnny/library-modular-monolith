import { existsSync } from 'node:fs'

import { elementAt } from './checked.ts'
import { loadContracts, requireContract, type Contract } from './contracts.ts'
import { graphOrViolation, parserReader, sortViolations, type SourceReader, type Violation } from './gate.ts'
import { locate, relativeName } from './layout.ts'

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

const COMPONENT_MODULE: Array<[string, string]> = [
  ['catalogue', 'catalogue'],
  ['patron', 'lending'],
  ['book', 'lending'],
  ['dailysheet', 'lending'],
  ['patronprofile', 'lending'],
]

/** The owner named by the data contract, or null for files that own no table. */
function ownerOf(file: string, srcDir: string): string | null {
  const where = locate(file, srcDir)
  if (where === null) return null
  if (where.role === 'layer' || where.role === 'face') return where.component
  if (where.role === 'factory') return where.module
  return null
}

/** The tables one owner may name; a factory also creates every table of its components. */
function ownTablesFor(
  owner: string,
  isFactory: boolean,
  owned: Map<string, Set<string>>,
): Set<string> {
  const own = new Set(owned.get(owner) ?? [])
  if (isFactory) {
    for (const [component, module] of COMPONENT_MODULE) {
      if (module === owner) for (const table of owned.get(component) ?? []) own.add(table)
    }
  }
  return own
}

/**
 * Analyse one template or factory call argument for its owner, appending every violation. The C# extractor
 * (dotnet-extract.ts) runs each C# factory's Exec and Prepare literal through it, as the factory case here.
 */
export function checkStatement(
  text: string,
  owner: string,
  file: string,
  line: number,
  isFactory: boolean,
  owned: Map<string, Set<string>>,
  tableOwner: Map<string, string>,
  violations: Violation[],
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

  const ownTables = ownTablesFor(owner, isFactory, owned)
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
        message: `table not in data: ${name}`,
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
        message: `table not in data: ${name}`,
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

/**
 * The data contract's table edges: each owner and a table it owns (lower case), without the edges to a
 * database node. The C# extractor (dotnet-extract.ts) reads the contract through this too.
 */
export function designedTables(contracts: Contract[]): Array<{ owner: string; table: string }> {
  const contract = requireContract(contracts, 'flowchart', 'data')
  if (contract.kind !== 'flowchart') {
    throw new Error('contract data is not a flowchart')
  }
  const databaseIds = new Set(contract.databaseNodes.map((node) => node.id))
  return contract.edges
    .filter((edge) => !databaseIds.has(edge.to))
    .map((edge) => ({ owner: edge.from, table: edge.to.toLowerCase() }))
}

/** Check tagged SQL templates and database calls against the data contract. */
const TRANSACTION_CONTROLS: ReadonlySet<string> = new Set(['BEGIN IMMEDIATE', 'COMMIT', 'ROLLBACK'])

/** Check the SQL templates and database calls against the data contract (`reader`: see gate.ts). */
export function checkData(srcDir: string, contractsDir: string, reader: SourceReader = parserReader): Violation[] {
  if (!existsSync(srcDir)) return []

  const designed = designedTables(loadContracts(contractsDir))

  const graph = graphOrViolation(srcDir, 'G4', 'G4-scan', reader)
  if (Array.isArray(graph)) return graph

  const owned = new Map<string, Set<string>>()
  const tableOwner = new Map<string, string>()
  for (const { owner, table } of designed) {
    let tables = owned.get(owner)
    if (tables === undefined) {
      tables = new Set()
      owned.set(owner, tables)
    }
    tables.add(table)
    tableOwner.set(table, owner)
  }

  const violations: Violation[] = []

  for (const misuse of graph.sqlMisuses) {
    violations.push({
      gate: 'G4',
      rule: 'G4-sql-tag',
      file: relativeName(misuse.file, srcDir),
      line: misuse.line,
      message: misuse.otherTag === true
        ? 'tagged template other than db.sql`...` not allowed'
        : 'sql tag must be written db.sql`...` (no type arguments, alias or brackets)',
    })
  }

  for (const call of graph.calls) {
    const file = relativeName(call.file, srcDir)
    const where = locate(call.file, srcDir)
    if (where !== null && where.role === 'factory') {
      // J06 ruling: text the runtime SQL capability checked is prepared in one exact shape,
      // `(checkedSql: string) => db.prepare(checkedSql)`; the capability enforces the rules.
      if (call.arg === null && call.checked) continue
      // J06 ruling: the factory's transaction controls are these exact literals, run with .exec.
      if (call.name === 'exec' && call.arg !== null && TRANSACTION_CONTROLS.has(call.arg)) continue
      if (call.arg === null) {
        violations.push({
          gate: 'G4',
          rule: 'G4-factory-call',
          file,
          line: call.line,
          message: `.${call.name} argument must be a string literal`,
        })
      } else {
        const owner = ownerOf(call.file, srcDir)
        if (owner !== null) {
          checkStatement(call.arg, owner, file, call.line, true, owned, tableOwner, violations)
        }
      }
      continue
    }
    violations.push({
      gate: 'G4',
      rule: 'G4-factory-call',
      file,
      line: call.line,
      message: `.${call.name}( outside the database factory`,
    })
  }

  for (const template of graph.sqlTemplates) {
    const file = relativeName(template.file, srcDir)
    const owner = ownerOf(template.file, srcDir)
    if (owner === null) {
      violations.push({
        gate: 'G4',
        rule: 'G4-factory-call',
        file,
        line: template.line,
        message: 'sql template outside an owner',
      })
      continue
    }

    const isFactory = locate(template.file, srcDir)?.role === 'factory'
    checkStatement(template.text, owner, file, template.line, isFactory, owned, tableOwner, violations)
  }

  return sortViolations(violations)
}
