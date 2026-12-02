import type { Contract, FlowchartContract } from '../contracts.ts'
import { requireContract } from '../contracts.ts'
import type { LibraryConfig } from './config.ts'

export function componentIds(domain: LibraryConfig['modules']['domains'][number]): string[] {
  return 'component' in domain.layout ? [domain.layout.component] : domain.layout.components.map(item => item.id)
}

export function flowchart(contracts: Contract[], name: string): FlowchartContract {
  const diagram = requireContract(contracts, 'flowchart', name)
  if (diagram.kind !== 'flowchart') throw new Error(`contract ${name} is not a flowchart`)
  return diagram
}

/** The flowchart edges as "from -> to" strings for both language gates. */
export function edgeSet(contracts: Contract[], name: string): Set<string> {
  const diagram = flowchart(contracts, name)
  return new Set(diagram.edges.map(edge => `${edge.from} -> ${edge.to}`))
}
