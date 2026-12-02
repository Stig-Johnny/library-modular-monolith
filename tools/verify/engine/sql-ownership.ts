import type { Contract } from '../contracts.ts'
import type { Violation } from '../gate.ts'
import type { LibraryConfig } from './config.ts'
import { componentIds, flowchart } from './node-domain.ts'
import { checkOwnedStatement } from './sql-statement.ts'

/** Both languages compare factory SQL with the tables of the module and its components. */
export function configuredOwnership(config: LibraryConfig) {
  const members = new Map(config.modules.domains.map(domain => [domain.id, componentIds(domain)]))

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

  return { designedTables, checkStatement }
}
