import { existsSync } from 'node:fs'
import path from 'node:path'

import { loadContracts } from '../contracts.ts'
import type { ImportGraph } from '../imports.ts'
import type { Location } from '../layout.ts'
import type { LibraryConfig } from './config.ts'
import type { Manifest } from './manifest-grammar.ts'
import { compare, contractEdges, renderDiagrams as markdown, summaryLine,
  type ExtractResult, type ModelDiagram, type Place } from './model-format.ts'

/** One module chart, each nested module's component chart in configured order, then the event chart. */
export function configuredModel(config: LibraryConfig,
  locate: (file: string, root: string) => Location | null, readGraph: (root: string) => ImportGraph<string>,
  readManifest: (file: string) => Manifest) {
  const componentCharts = new Map<string, string>()
  for (const domain of config.modules.domains) {
    if ('contract' in domain.layout) componentCharts.set(domain.id, domain.layout.contract)
  }
  const modules = config.contracts.modules
  const events = config.contracts.events
  const names = [modules, ...componentCharts.values(), events]
  const arrow = (from: string, to: string) => from + ' --> ' + to

  function placeEdges(from: Place, to: Place) {
    const crossing = from.module !== to.module
    const target = crossing ? to.module : to.component
    const component = componentCharts.has(from.module) && from.component !== null &&
      target !== null && (crossing || target !== from.component) ? arrow(from.component, target) : null
    return { module: crossing ? arrow(from.module, to.module) : null, component }
  }

  function extractDiagrams(srcDir: string, contractsDir: string): ModelDiagram[] {
    const contracts = loadContracts(contractsDir)
    const designed = names.map(name => ({ name, edges: contractEdges(contracts, name) }))
    const actual = new Map(names.map(name => [name, new Set<string>()]))
    if (existsSync(srcDir)) {
      for (const ref of readGraph(srcDir).edges) {
        if (ref.to.startsWith('node:')) continue
        const from = locate(ref.from, srcDir)
        const to = locate(ref.to, srcDir)
        if (!from || !to) continue
        const edges = placeEdges(from, to)
        if (edges.module !== null) actual.get(modules)?.add(edges.module)
        const chart = componentCharts.get(from.module)
        if (chart !== undefined && edges.component !== null) actual.get(chart)?.add(edges.component)
      }
      const deliveries = actual.get(events)
      for (const domain of config.modules.domains) {
        const manifestFile = path.join(srcDir, domain.nodeDirectory, domain.nodeManifest)
        if (!existsSync(manifestFile)) continue
        const manifest = readManifest(manifestFile)
        for (const direction of ['publishes', 'handles'] as const) {
          for (const { component, events: emitted } of manifest[direction]) {
            for (const { name } of emitted) {
              deliveries?.add(direction === 'publishes' ? arrow(component, name) : arrow(name, component))
            }
          }
        }
      }
    }
    return designed.map(({ name, edges }) => {
      const observed = actual.get(name) ?? new Set<string>()
      return { name, comparison: compare(edges, observed), edges: [...observed].sort(), events: name === events }
    })
  }

  // Existing library callers use a named triple. Other topologies use the ordered diagram API.
  function compatibilityChart(): string {
    const [chart] = componentCharts.values()
    if (componentCharts.size !== 1 || chart === undefined) throw new Error('the three-diagram compatibility result requires exactly one component graph')
    return chart
  }
  function extractActual(srcDir: string, contractsDir: string): ExtractResult {
    compatibilityChart()
    const [module, component, event] = extractDiagrams(srcDir, contractsDir)
    if (!module || !component || !event) throw new Error('missing compatibility diagram')
    return { modules: module.comparison, components: component.comparison, events: event.comparison,
      actual: { modules: module.edges, components: component.edges, events: event.edges } }
  }
  function diagrams(result: ExtractResult): ModelDiagram[] {
    const fields = [['modules', modules], ['components', compatibilityChart()], ['events', events]] as const
    return fields.map(([field, name]) => ({ name, comparison: result[field], edges: result.actual[field], events: field === 'events' }))
  }
  const renderDiagrams = (charts: ModelDiagram[], commit: string | undefined) => markdown(config.generator, commit, charts)
  const summaryDiagrams = (charts: ModelDiagram[]) => charts.map(chart => summaryLine(chart.name, chart.comparison))
  const renderActual = (result: ExtractResult, commit: string | undefined) => renderDiagrams(diagrams(result), commit)
  const summaryLines = (result: ExtractResult) => summaryDiagrams(diagrams(result))
  return { placeEdges, extractDiagrams, renderDiagrams, summaryDiagrams, extractActual, renderActual, summaryLines }
}
