import { existsSync } from 'node:fs'
import path from 'node:path'

import { loadContracts, type Contract } from './contracts.ts'
import { elementAt } from './checked.ts'
import { edgeSet, parserReader, type SourceReader } from './gate.ts'
import { MODULES, readManifest } from './g3-events.ts'
import { buildImportGraph } from './imports.ts'
import { locate } from './layout.ts'
import { generatedLine } from './generated.ts'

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

/** Where a file sits, as far as the module and lending-component diagrams care. */
export type Place = { module: string; component: string | null }

/**
 * The module edge and the lending-component edge one reference from `from` to `to` spells, or null where it
 * spells none. The C# extractor (dotnet-extract.ts) counts its references with this rule too, so both apps
 * are measured the same way.
 */
export function placeEdges(from: Place, to: Place): { module: string | null; component: string | null } {
  const module = from.module === to.module ? null : `${from.module} --> ${to.module}`
  if (from.module !== 'lending' || from.component === null) return { module, component: null }
  if (to.module !== 'lending') return { module, component: `${from.component} --> ${to.module}` }
  const component =
    to.component !== null && to.component !== from.component ? `${from.component} --> ${to.component}` : null
  return { module, component }
}

/** Extract the module, component and event edges the code has today (`reader`: see gate.ts). */
export function extractActual(srcDir: string, contractsDir: string, reader: SourceReader = parserReader): ExtractResult {
  const contracts = loadContracts(contractsDir)
  const designedModules = contractEdges(contracts, 'modules')
  const designedComponents = contractEdges(contracts, 'lending-components')
  const designedEvents = contractEdges(contracts, 'events')

  const actualModules = new Set<string>()
  const actualComponents = new Set<string>()
  const actualEvents = new Set<string>()

  if (existsSync(srcDir)) {
    const graph = buildImportGraph(srcDir, reader.scan)

    for (const edge of graph.edges) {
      if (edge.to.startsWith('node:')) continue
      const from = locate(edge.from, srcDir)
      const to = locate(edge.to, srcDir)
      if (from === null || to === null) continue

      const edges = placeEdges(from, to)
      if (edges.module !== null) actualModules.add(edges.module)
      if (edges.component !== null) actualComponents.add(edges.component)
    }

    for (const module of MODULES) {
      const file = path.join(srcDir, module, 'module.ts')
      if (!existsSync(file)) continue
      const manifest = readManifest(file, reader.tokens)
      for (const entry of manifest.publishes) {
        for (const event of entry.events) {
          actualEvents.add(`${entry.component} --> ${event.name}`)
        }
      }
      for (const entry of manifest.handles) {
        for (const event of entry.events) {
          actualEvents.add(`${event.name} --> ${entry.component}`)
        }
      }
    }
  }

  return {
    modules: compare(designedModules, actualModules),
    components: compare(designedComponents, actualComponents),
    events: compare(designedEvents, actualEvents),
    actual: {
      modules: [...actualModules].sort(),
      components: [...actualComponents].sort(),
      events: [...actualEvents].sort(),
    },
  }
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

/** Render the actual diagrams as Markdown that the contract parser ignores. */
export function renderActual(result: ExtractResult, commit: string | undefined): string {
  const lines = [
    '# Actual architecture',
    '',
    `${generatedLine('tools/verify/extract.ts', commit)} Compare it with the approved contracts.`,
  ]

  const sections: Array<{
    name: string
    comparison: Comparison
    edges: string[]
    events: boolean
  }> = [
    { name: 'modules', comparison: result.modules, edges: result.actual.modules, events: false },
    {
      name: 'lending-components',
      comparison: result.components,
      edges: result.actual.components,
      events: false,
    },
    { name: 'events', comparison: result.events, edges: result.actual.events, events: true },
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

/** One line per diagram for the gate report. */
export function summaryLines(result: ExtractResult): string[] {
  const sections: Array<[string, Comparison]> = [
    ['modules', result.modules],
    ['lending-components', result.components],
    ['events', result.events],
  ]
  return sections.map(([name, comparison]) => summaryLine(name, comparison))
}

if (import.meta.main) {
  const repo = path.resolve(import.meta.dirname, '../..')
  const result = extractActual(
    path.join(repo, 'apps/node/src'),
    path.join(repo, 'docs/architecture'),
  )
  process.stdout.write(renderActual(result, process.env.GIT_COMMIT))
}
