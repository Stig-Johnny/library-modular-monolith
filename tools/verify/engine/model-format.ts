import type { Contract } from '../contracts.ts'
import { elementAt } from '../checked.ts'
import { edgeSet } from './node-domain.ts'
import { generatedLine } from '../generated.ts'

export type Comparison = {
  designed: number
  built: string[]
  notBuilt: string[]
  notDesigned: string[]
}

export type ExtractResult = {
  modules: Comparison
  components: Comparison
  events: Comparison
  actual: { modules: string[]; components: string[]; events: string[] }
}

/** The edges of a flowchart contract as "from --> to" strings (gate.ts's edgeSet, in diagram arrows). */
export function contractEdges(contracts: Contract[], name: string): Set<string> {
  return new Set([...edgeSet(contracts, name)].map((edge) => edge.replace(' -> ', ' --> ')))
}

/** Compare the designed edge set with the edges the code actually has. */
export function compare(designed: Set<string>, built: Set<string>): Comparison {
  const actual = [...built].sort()
  return {
    designed: designed.size,
    // Review fix: "built" counts only designed edges, so it can never exceed the design.
    built: actual.filter((edge) => designed.has(edge)),
    notBuilt: [...designed].filter((edge) => !built.has(edge)).sort(),
    notDesigned: actual.filter((edge) => !designed.has(edge)),
  }
}

export type Place = { module: string; component: string | null }

export type ModelDiagram = {
  name: string
  comparison: Comparison
  edges: string[]
  events: boolean
}

/** Render one event edge with its event node, as the contract files spell it. */
function renderEventEdge(edge: string): string {
  const parts = edge.split(' --> ')
  if (parts.length !== 2) return `  ${edge}`
  const from = elementAt(parts, 0)
  const to = elementAt(parts, 1)
  // Contract event node ids are capitalised; modules and components are not.
  if (/^[A-Z]/.test(to)) return `  ${from} --> ${to}{{${to}}}`
  if (/^[A-Z]/.test(from)) return `  ${from}{{${from}}} --> ${to}`
  return `  ${edge}`
}

export function renderDiagrams(generator: string, commit: string | undefined, sections: ModelDiagram[], verifier?: string): string {
  const lines = [
    '# Actual architecture',
    '',
    `${generatedLine(generator, commit, verifier)} Compare it with the approved contracts.`,
  ]

  for (const section of sections) {
    lines.push('', `## ${section.name}`, '', '```mermaid', 'flowchart LR', '  %% generated: actual')
    for (const edge of section.edges) {
      lines.push(section.events ? renderEventEdge(edge) : `  ${edge}`)
    }
    lines.push(
      '```',
      '',
      `Built ${section.comparison.built.length} of ${section.comparison.designed} designed edges.`,
    )
    if (section.comparison.notBuilt.length > 0) {
      lines.push(`Not built yet: ${section.comparison.notBuilt.join(', ')}`)
    }
    if (section.comparison.notDesigned.length > 0) {
      lines.push(`Not designed (the gates fail on these): ${section.comparison.notDesigned.join(', ')}`)
    }
  }

  return `${lines.join('\n')}\n`
}

/** The gate report's line for one diagram; the C# extractor's lines use it too, so both read alike. */
export function summaryLine(name: string, comparison: Comparison): string {
  const extra =
    comparison.notDesigned.length > 0
      ? ` (${comparison.notDesigned.length} not designed)`
      : ''
  return `design vs code: ${name} ${comparison.built.length}/${comparison.designed} edges built${extra}`
}
