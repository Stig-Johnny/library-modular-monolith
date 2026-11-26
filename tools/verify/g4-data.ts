import { existsSync } from 'node:fs'

import { loadContracts, requireContract } from './contracts.ts'
import { graphOrViolation, sortViolations, type Violation } from './gate.ts'
import { locate, relativeName } from './layout.ts'

type SqlToken = {
  kind: 'word' | 'string' | 'number' | 'placeholder' | 'punct'
  value: string
}

type Analysis = { reason: string } | { tables: string[]; cteNames: Set<string> }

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
    const c = text[index]
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f' || c === '\v') {
      index += 1
      continue
    }
    if (c === '-' && text[index + 1] === '-') return { reason: 'comment' }
    if (c === '/' && text[index + 1] === '*') return { reason: 'comment' }
    if (c === '"' || c === '`' || c === '[') return { reason: 'quoted identifier' }
    if (c === "'") {
      index += 1
      let closed = false
      while (index < text.length) {
        if (text[index] === "'") {
          if (text[index + 1] === "'") {
            index += 2
            continue
          }
          index += 1
          closed = true
          break
        }
        index += 1
      }
      if (!closed) return { reason: 'statement' }
      tokens.push({ kind: 'string', value: '' })
      continue
    }
    if (c === '?') {
      tokens.push({ kind: 'placeholder', value: '?' })
      index += 1
      continue
    }
    if (SQL_WORD_START.test(c)) {
      let value = ''
      while (index < text.length && SQL_WORD_PART.test(text[index])) {
        value += text[index]
        index += 1
      }
      tokens.push({ kind: 'word', value })
      continue
    }
    if (SQL_DIGIT.test(c)) {
      let value = ''
      while (index < text.length && SQL_NUMBER_PART.test(text[index])) {
        value += text[index]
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
    const name = tokens[index]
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
  const tokenized = tokenizeSql(text)
  if ('reason' in tokenized) return tokenized
  const tokens = tokenized.tokens

  for (const token of tokens) {
    if (token.kind !== 'word') continue
    const word = token.value.toLowerCase()
    if (word === 'attach' || word === 'detach' || word === 'pragma') {
      return { reason: word.toUpperCase() }
    }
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
      const token = tokens[index]
      if (isPunct(token, '(')) return index - 1
      if (token.kind !== 'word' && token.kind !== 'placeholder') return index - 1
      const name = takeName(token)
      if (name !== null) tables.push(name)
      index += 1

      if (index < tokens.length) {
        const next = tokens[index]
        if (isWord(next, 'as')) {
          index += 1
          if (index < tokens.length && tokens[index].kind === 'word') index += 1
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
    const token = tokens[index]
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
  return { tables, cteNames }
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

/** Check tagged SQL templates and database calls against the data contract. */
export function checkData(srcDir: string, contractsDir: string): Violation[] {
  if (!existsSync(srcDir)) return []

  const contracts = loadContracts(contractsDir)
  const contract = requireContract(contracts, 'flowchart', 'data')
  if (contract.kind !== 'flowchart') {
    throw new Error('contract data is not a flowchart')
  }

  const graph = graphOrViolation(srcDir, 'G4')
  if (Array.isArray(graph)) return graph

  const databaseIds = new Set(contract.databaseNodes.map((node) => node.id))
  const owned = new Map<string, Set<string>>()
  const tableOwner = new Map<string, string>()
  for (const edge of contract.edges) {
    if (databaseIds.has(edge.to)) continue
    const table = edge.to.toLowerCase()
    let tables = owned.get(edge.from)
    if (tables === undefined) {
      tables = new Set()
      owned.set(edge.from, tables)
    }
    tables.add(table)
    tableOwner.set(table, edge.from)
  }

  const violations: Violation[] = []

  for (const call of graph.calls) {
    const where = locate(call.file, srcDir)
    if (where !== null && where.role === 'factory') continue
    violations.push({
      gate: 'G4',
      file: relativeName(call.file, srcDir),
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
        file,
        line: template.line,
        message: 'sql template outside an owner',
      })
      continue
    }

    const analysis = analyseSql(template.text)
    if ('reason' in analysis) {
      violations.push({
        gate: 'G4',
        file,
        line: template.line,
        message: `SQL G4 cannot analyse (${analysis.reason})`,
      })
      continue
    }

    // Review fix: a module's factory creates every table of the module, its components' included.
    const ownTables = new Set(owned.get(owner) ?? [])
    if (locate(template.file, srcDir)?.role === 'factory') {
      for (const [component, module] of COMPONENT_MODULE) {
        if (module === owner) for (const table of owned.get(component) ?? []) ownTables.add(table)
      }
    }
    for (const table of analysis.tables) {
      const name = table.toLowerCase()
      if (analysis.cteNames.has(name)) continue
      if (ownTables.has(name)) continue
      const other = tableOwner.get(name)
      if (other !== undefined && other !== owner) {
        violations.push({
          gate: 'G4',
          file,
          line: template.line,
          message: `table of another owner: ${name} (owned by ${other})`,
        })
      } else {
        violations.push({
          gate: 'G4',
          file,
          line: template.line,
          message: `table not in data: ${name}`,
        })
      }
    }
  }

  return sortViolations(violations)
}
