import { existsSync } from 'node:fs'

import { checkOwnedStatement } from '../../engine/sql-statement.ts'
import { loadContracts, requireContract, type Contract } from '../../contracts.ts'
import { graphOrViolation, sortViolations, type Violation } from './gate.ts'
import { locate, relativeName } from './layout.ts'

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
  checkOwnedStatement(text, owner, file, line, ownTablesFor(owner, isFactory, owned), tableOwner, violations, 'data')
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

/** Check the SQL templates and database calls against the data contract. */
export function checkData(srcDir: string, contractsDir: string): Violation[] {
  if (!existsSync(srcDir)) return []

  const designed = designedTables(loadContracts(contractsDir))

  const graph = graphOrViolation(srcDir, 'G4', 'G4-scan')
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
