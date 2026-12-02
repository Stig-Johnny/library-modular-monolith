import { existsSync } from 'node:fs'
import path from 'node:path'

import { loadContracts } from '../../contracts.ts'
import { compare, contractEdges, renderDiagrams, summaryLine, type Comparison, type ExtractResult, type Place } from '../../engine/model-format.ts'
import { MODULES, readManifest } from './g3-events.ts'
import { buildImportGraph } from './imports.ts'
import { locate } from './layout.ts'

export { compare, contractEdges, summaryLine, type Comparison, type ExtractResult, type Place } from '../../engine/model-format.ts'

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

/** Extract the module, component and event edges the code has today. */
export function extractActual(srcDir: string, contractsDir: string): ExtractResult {
  const contracts = loadContracts(contractsDir)
  const designedModules = contractEdges(contracts, 'modules')
  const designedComponents = contractEdges(contracts, 'lending-components')
  const designedEvents = contractEdges(contracts, 'events')

  const actualModules = new Set<string>()
  const actualComponents = new Set<string>()
  const actualEvents = new Set<string>()

  if (existsSync(srcDir)) {
    const graph = buildImportGraph(srcDir)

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
      const manifest = readManifest(file)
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

/** Render the actual diagrams as Markdown that the contract parser ignores. */
export function renderActual(result: ExtractResult, commit: string | undefined): string {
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

  return renderDiagrams('tools/verify/extract.ts', commit, sections)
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
  const repo = path.resolve(import.meta.dirname, '../../../..')
  const result = extractActual(
    path.join(repo, 'apps/node/src'),
    path.join(repo, 'docs/architecture'),
  )
  process.stdout.write(renderActual(result, process.env.GIT_COMMIT))
}
