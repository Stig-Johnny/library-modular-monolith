import { SQLITE_EXTENSION_NAMES } from '../scanned.ts'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { loadContracts } from '../contracts.ts'
import { edgeSet, graphOrViolation, sortViolations, type Violation } from '../gate.ts'
import { findCycles, type ImportEdge, type ImportGraph } from '../imports.ts'
import { relativeName, type Location } from './node-layout.ts'
import type { LibraryConfig } from './config.ts'

type Finding = [rule: string, message: string]
type Located = (file: string, srcDir: string) => Location | null
type ModuleEdges = { selector: string; face: string; edges: Set<string> }
type InspectEdge = (edge: ImportEdge, from: Location, srcDir: string) => Finding | undefined

function arrow(from: string | null, to: string | null): string {
  return `${from} -> ${to}`
}

/** G1 checks module and component boundaries. G2 checks imports within a layer and built-in grants. */
export function configuredStructure(config: LibraryConfig, locate: Located, readGraph: (root: string) => ImportGraph<string>) {
  const { composition, kernel, domains } = config.modules
  const faces = new Map<string, string>([kernel, ...domains].map(m => [m.id, m.nodeDirectory + '/' + m.nodeFace]))
  // A common face convention can also describe the composition entry's lack of a module face.
  const commonFace = domains.every(module => module.nodeFace === kernel.nodeFace) ? kernel.nodeFace : null
  const grants = config.node.builtins
  const layers = new Map(grants.layers.map(grant => [grant.layer, grant]))

  function edgeFindings(graph: ImportGraph<string>, srcDir: string, gate: 'G1' | 'G2', inspect: InspectEdge): Violation[] {
    const findings: Violation[] = []
    for (const edge of graph.edges) {
      const location = locate(edge.from, srcDir)
      const finding = location && inspect(edge, location, srcDir)
      if (finding) {
        const [rule, message] = finding
        findings.push({ gate, rule, message, file: relativeName(edge.from, srcDir), line: edge.line })
      }
    }
    return findings
  }

  function boundary(edges: Set<string>, components: Map<string, ModuleEdges>): InspectEdge {
    return (edge, from, srcDir) => {
      if (from.role === 'manifest') {
        return ['G1-manifest-import', path.basename(edge.from) + ' may not import anything']
      }
      if (edge.to.startsWith('node:')) return
      const to = locate(edge.to, srcDir)
      if (!to) return
      const target = relativeName(edge.to, srcDir)
      const basename = path.basename(target)
      const own = from.module === to.module
      const importerIsFace = relativeName(edge.from, srcDir) === faces.get(from.module)

      if (to.role === 'manifest') {
        if (edge.kind === 'export') return ['G1-manifest-import', `${basename} may not be re-exported: ${target}`]
        if (!(own && importerIsFace) && from.module !== composition.id) {
          return ['G1-manifest-import', `${basename} may be imported only by its module face or ${composition.nodeEntry}: ${target}`]
        }
        return
      }
      if (to.role === 'factory' && edge.kind === 'export') {
        return ['G1-database-import', `${basename} may not be re-exported: ${target}`]
      }
      if (!own) {
        const transition = arrow(from.module, to.module)
        if (!edges.has(transition)) {
          return ['G1-module-edge', `import not in ${config.contracts.modules}: ${transition}`]
        }
        if (to.role === 'factory') return ['G1-database-import', `${basename} of another module: ${target}`]
        const face = faces.get(to.module)
        if (target !== face) {
          const expected = face === undefined ? commonFace : path.basename(face)
          return ['G1-past-face', expected
            ? `import past ${expected}: ${target}`
            : `the composition entry has no importable module face: ${target}`]
        }
      } else if (to.role === 'factory') {
        const allowed = edge.typeOnly ? from.role === 'layer' && from.layer === config.node.factoryTypeImporterLayer : importerIsFace
        if (!allowed) {
          return ['G1-database-import',
            `${basename} may be imported only by its module face (or as a type by ${config.node.factoryTypeImporterLayer}): ${target}`]
        }
        return
      }

      const nested = components.get(from.module)
      if (!nested) return
      const external = !own && from.component !== null && to.module !== composition.id
      if (!external && !(own && from.component !== to.component)) return
      const transition = arrow(from.component, external ? to.module : to.component)
      if (!nested.edges.has(transition)) {
        return ['G1-component-edge', `import not in ${nested.selector}: ${transition}`]
      }
      if (own && to.role !== 'face') {
        return ['G1-past-face', `import past ${nested.face}: ${target}`]
      }
      return
    }
  }

  function checkModules(srcDir: string, contractsDir: string): Violation[] {
    if (!existsSync(srcDir)) return []
    const diagrams = loadContracts(contractsDir)
    const modules = edgeSet(diagrams, config.contracts.modules)
    const components = new Map<string, ModuleEdges>()
    for (const { id, layout } of domains) {
      if ('contract' in layout) {
        components.set(id, { selector: layout.contract, face: layout.nodeComponentFace, edges: edgeSet(diagrams, layout.contract) })
      }
    }
    const graph = graphOrViolation(srcDir, 'G1', 'G1-scan', readGraph)
    if (Array.isArray(graph)) return graph
    const findings: Violation[] = []
    function report(file: string, line: number, rule: string, message: string): void {
      findings.push({ gate: 'G1', file: relativeName(file, srcDir), line, rule, message })
    }
    const outside = graph.files.filter(file => !locate(file, srcDir))
    for (const file of graph.others.concat(outside)) report(file, 1, 'G1-source-layout', 'file outside the source layout')
    const seen = new Set<string>()
    for (const { file, line, name } of graph.hazards) {
      if (SQLITE_EXTENSION_NAMES.has(name)) continue // G4 owns the SQLite driver policy.
      if (relativeName(file, srcDir) === composition.nodeEntry && config.node.mainHazards.includes(name)) continue
      const key = file + ':' + line
      if (!seen.has(key)) {
        seen.add(key)
        const message = name === 'regex literal' ? 'regex literal not allowed (use new RegExp)' : 'dynamic loading not allowed: ' + name
        report(file, line, 'G1-loading', message)
      }
    }
    findings.push(...edgeFindings(graph, srcDir, 'G1', boundary(modules, components)))
    for (const cycle of findCycles(graph)) {
      const first = cycle[0]
      if (first === undefined) throw new Error('empty import cycle')
      report(first, 1, 'G1-cycle', 'value-import cycle: ' + cycle.map(file => relativeName(file, srcDir)).join(', '))
    }
    return sortViolations(findings)
  }

  function builtin(edge: ImportEdge, from: Location): Finding | undefined {
    const target = edge.to
    if (from.role === 'factory' && grants.factory.includes(target)) {
      if (edge.kind === 'export') return ['G2-builtin', path.basename(edge.from) + ' may not re-export ' + target]
      return
    }
    if (from.role === 'main' && grants.composition.includes(target)) return
    let place: string = from.role
    if (from.role === 'layer' && from.layer !== null) {
      place = from.layer
      const grant = layers.get(place)
      if (grant?.imports.includes(target)) return
      if (grant?.typeOnly.includes(target)) {
        return edge.typeOnly ? undefined : ['G2-builtin', `${target} only as import type in ${place}`]
      }
    }
    if (from.role === 'main' || from.role === 'commons') place = from.module
    return ['G2-builtin', `built-in not allowed in ${place}: ${target}`]
  }

  function checkLayers(srcDir: string, contractsDir: string): Violation[] {
    if (!existsSync(srcDir)) return []
    const selector = config.contracts.layers
    const allowed = edgeSet(loadContracts(contractsDir), selector)
    const graph = graphOrViolation(srcDir, 'G2', 'G2-scan', readGraph)
    if (Array.isArray(graph)) return graph
    return sortViolations(edgeFindings(graph, srcDir, 'G2', (edge, from) => {
      if (edge.to.startsWith('node:')) return builtin(edge, from)
      if (from.role !== 'layer') return
      const to = locate(edge.to, srcDir)
      if (!to || from.module !== to.module || from.component !== to.component) return
      if (to.role === 'face') {
        return ['G2-own-face', `layer imports its own ${path.basename(edge.to)}: ${relativeName(edge.to, srcDir)}`]
      }
      const transition = arrow(from.layer, to.layer)
      if (to.role === 'layer' && from.layer !== to.layer && !allowed.has(transition)) {
        return ['G2-layer-edge', `import not in ${selector}: ${transition} (${from.component})`]
      }
      return
    }))
  }
  return { checkModules, checkLayers }
}
