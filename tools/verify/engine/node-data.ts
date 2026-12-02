import { existsSync } from 'node:fs'

import { loadContracts, type Contract } from '../contracts.ts'
import { graphOrViolation, sortViolations, type Violation } from '../gate.ts'
import type { ImportGraph } from '../imports.ts'
import { relativeName, type Location } from '../layout.ts'
import type { LibraryConfig } from './config.ts'
import { componentIds, flowchart } from './node-domain.ts'
import { checkOwnedStatement } from './sql-statement.ts'

export function configuredData(config: LibraryConfig,
  locate: (file: string, root: string) => Location | null, readGraph: (root: string) => ImportGraph<string>) {
  const members = new Map(config.modules.domains.map(domain => [domain.id, componentIds(domain)]))
  const api = config.node.bindings

  function designedTables(contracts: Contract[]) {
    const diagram = flowchart(contracts, config.contracts.data)
    const databases = new Set(diagram.databaseNodes.map(entry => entry.id))
    return diagram.edges.flatMap(({ from, to }) => databases.has(to) ? [] : [{ owner: from, table: to.toLowerCase() }])
  }

  function checkStatement(text: string, owner: string, file: string, line: number, factory: boolean,
    owned: Map<string, Set<string>>, tableOwner: Map<string, string>, violations: Violation[]) {
    const owners = factory ? [owner, ...(members.get(owner) ?? [])] : [owner]
    const allowed = new Set(owners.flatMap(id => [...(owned.get(id) ?? [])]))
    checkOwnedStatement(text, owner, file, line, allowed, tableOwner, violations, config.contracts.data)
  }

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
