import { SQLITE_EXTENSION_NAMES } from '../scanned.ts'
import { existsSync } from 'node:fs'

import { loadContracts } from '../contracts.ts'
import { graphOrViolation, sortViolations, type Violation } from '../gate.ts'
import type { ImportGraph } from '../imports.ts'
import { relativeName, type Location } from './node-layout.ts'
import type { LibraryConfig } from './config.ts'
import { configuredOwnership } from './sql-ownership.ts'

export function configuredData(config: LibraryConfig,
  locate: (file: string, root: string) => Location | null, readGraph: (root: string) => ImportGraph<string>) {
  const api = config.node.bindings
  const { designedTables, checkStatement } = configuredOwnership(config)

  function checkData(srcDir: string, contractsDir: string): Violation[] {
    if (!existsSync(srcDir)) return []
    const tables = designedTables(loadContracts(contractsDir))
    const graph = graphOrViolation(srcDir, 'G4', 'G4-scan', readGraph)
    if (Array.isArray(graph)) return graph
    const tableOwner = new Map(tables.map(({ owner, table }) => [table, owner]))
    const owned = new Map<string, Set<string>>()
    for (const { owner, table } of tables) {
      const current = owned.get(owner) ?? new Set<string>()
      current.add(table)
      owned.set(owner, current)
    }

    const violations: Violation[] = []
    function report(rule: string, at: { file: string; line: number }, message: string): void {
      violations.push({ gate: 'G4', rule, file: relativeName(at.file, srcDir), line: at.line, message })
    }
    const tag = config.diagnostics.sqlReceiver + '.' + api.sqlTag + '`...`'
    for (const hazard of graph.hazards) {
      if (SQLITE_EXTENSION_NAMES.has(hazard.name)) report('G4-factory-call', hazard, 'SQLite extension loading is disabled: ' + hazard.name)
    }
    for (const misuse of graph.sqlMisuses) {
      report('G4-sql-tag', misuse, misuse.otherTag
        ? `tagged template other than ${tag} not allowed`
        : `${api.sqlTag} tag must be written ${tag} (no type arguments, alias or brackets)`)
    }
    for (const call of graph.calls) {
      const where = locate(call.file, srcDir)
      if (where?.role !== 'factory') {
        report('G4-factory-call', call, `.${call.name}( outside the database factory`)
      } else if (call.arg === null) {
        if (!call.checked) report('G4-factory-call', call, `.${call.name} argument must be a string literal`)
      } else if (call.name !== api.execute || !config.node.factoryTransactions.includes(call.arg)) {
        checkStatement(call.arg, where.module, relativeName(call.file, srcDir), call.line, true, owned, tableOwner, violations)
      }
    }
    for (const template of graph.sqlTemplates) {
      const where = locate(template.file, srcDir)
      const factory = where?.role === 'factory'
      const owner = factory ? where.module : where?.role === 'layer' || where?.role === 'face' ? where.component : null
      if (owner === null) report('G4-factory-call', template, `${api.sqlTag} template outside an owner`)
      else checkStatement(template.text, owner, relativeName(template.file, srcDir), template.line, factory, owned, tableOwner, violations)
    }
    return sortViolations(violations)
  }

  return { checkData, designedTables, checkStatement }
}
