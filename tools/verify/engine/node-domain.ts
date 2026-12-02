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
