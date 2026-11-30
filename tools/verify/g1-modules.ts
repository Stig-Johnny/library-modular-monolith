import { existsSync } from 'node:fs'

import { loadContracts } from './contracts.ts'
import { elementAt } from './checked.ts'
import { findCycles } from './imports.ts'
import { edgeSet, graphOrViolation, parserReader, sortViolations, type SourceReader, type Violation } from './gate.ts'
import { locate, relativeName, type Location } from './layout.ts'

export type { Violation } from './gate.ts'

function isModuleFace(module: string, target: string): boolean {
  if (module === 'catalogue') return target === 'catalogue/index.ts'
  if (module === 'lending') return target === 'lending/index.ts'
  if (module === 'commons') return target === 'commons/index.ts'
  return false
}

/** The module face: catalogue/index.ts or lending/index.ts (role root). Review fix: a lending
 * component's index.ts is a face too, but not the module's. */
function mayValueImportDatabase(where: Location): boolean {
  return (where.role === 'face' && where.module === 'catalogue') || where.role === 'root'
}

/** Check the import graph against the modules and lending-components contracts (`reader`: see gate.ts). */
export function checkModules(srcDir: string, contractsDir: string, reader: SourceReader = parserReader): Violation[] {
  if (!existsSync(srcDir)) return []

  const contracts = loadContracts(contractsDir)
  const moduleEdges = edgeSet(contracts, 'modules')
  const componentEdges = edgeSet(contracts, 'lending-components')

  const graph = graphOrViolation(srcDir, 'G1', 'G1-scan', reader)
  if (Array.isArray(graph)) return graph

  const violations: Violation[] = []

  for (const entry of graph.others) {
    violations.push({
      gate: 'G1',
      rule: 'G1-source-layout',
      file: relativeName(entry, srcDir),
      line: 1,
      message: 'file outside the source layout',
    })
  }

  for (const file of graph.files) {
    if (locate(file, srcDir) === null) {
      violations.push({
        gate: 'G1',
        rule: 'G1-source-layout',
        file: relativeName(file, srcDir),
        line: 1,
        message: 'file outside the source layout',
      })
    }
  }

  // At most one hazard violation per file and line: the first hazard in source order.
  const reportedHazards = new Set<string>()
  for (const hazard of graph.hazards) {
    const name = relativeName(hazard.file, srcDir)
    // Second review: main.ts may read the environment (process) and nothing else on the list.
    if (name === 'main.ts' && (hazard.name === 'process.env' || hazard.name === 'process.argv')) continue
    const key = `${name}:${hazard.line}`
    if (reportedHazards.has(key)) continue
    reportedHazards.add(key)
    violations.push({
      gate: 'G1',
      rule: 'G1-loading',
      file: name,
      line: hazard.line,
      message:
        hazard.name === 'regex literal'
          ? 'regex literal not allowed (use new RegExp)'
          : `dynamic loading not allowed: ${hazard.name}`,
    })
  }

  for (const edge of graph.edges) {
    const from: Location | null = locate(edge.from, srcDir)
    if (from === null) continue

    // A manifest is the one literal it is; any import from it is a G1 violation, built-ins
    // included, and is reported before the built-in skip below.
    if (from.role === 'manifest') {
      violations.push({
        gate: 'G1',
        rule: 'G1-manifest-import',
        file: relativeName(edge.from, srcDir),
        line: edge.line,
        message: 'module.ts may not import anything',
      })
      continue
    }

    if (edge.to.startsWith('node:')) continue

    const to: Location | null = locate(edge.to, srcDir)
    if (to === null) continue

    const target = relativeName(edge.to, srcDir)
    let found: { rule: string; message: string } | null = null

    // A manifest may be imported only by its own module's face or by main.ts, and never re-exported.
    if (to.role === 'manifest') {
      if (edge.kind === 'export') {
        violations.push({
          gate: 'G1',
          rule: 'G1-manifest-import',
          file: relativeName(edge.from, srcDir),
          line: edge.line,
          message: `module.ts may not be re-exported: ${target}`,
        })
        continue
      }
      const byMain = from.module === 'main'
      const byOwnFace =
        from.module === to.module && isModuleFace(to.module, relativeName(edge.from, srcDir))
      if (!byMain && !byOwnFace) {
        violations.push({
          gate: 'G1',
          rule: 'G1-manifest-import',
          file: relativeName(edge.from, srcDir),
          line: edge.line,
          message: `module.ts may be imported only by its module face or main.ts: ${target}`,
        })
      }
      continue
    }

    // Second review addition: a re-export would hand the database factory to anyone who may
    // import the face, so database.ts is never re-exported.
    if (edge.kind === 'export' && to.role === 'factory') {
      found = { rule: 'G1-database-import', message: `database.ts may not be re-exported: ${target}` }
    }

    if (found === null && from.module !== to.module) {
      if (!moduleEdges.has(`${from.module} -> ${to.module}`)) {
        found = { rule: 'G1-module-edge', message: `import not in modules: ${from.module} -> ${to.module}` }
      } else if (to.role === 'factory') {
        found = { rule: 'G1-database-import', message: `database.ts of another module: ${target}` }
      } else if (!isModuleFace(to.module, target)) {
        found = { rule: 'G1-past-face', message: `import past index.ts: ${target}` }
      }
    }

    // A module's own database.ts: value imports only from its face, type imports only from
    // that module's infrastructure.
    if (found === null && from.module === to.module && to.role === 'factory') {
      const valueFromFace = !edge.typeOnly && mayValueImportDatabase(from)
      const typeFromInfrastructure =
        edge.typeOnly && from.role === 'layer' && from.layer === 'infrastructure'
      if (!valueFromFace && !typeFromInfrastructure) {
        found = {
          rule: 'G1-database-import',
          message: `database.ts may be imported only by its module face (or as a type by infrastructure): ${target}`,
        }
      }
    }

    if (
      found === null &&
      from.module === 'lending' &&
      to.module === 'lending' &&
      from.component !== to.component &&
      to.role !== 'factory'
    ) {
      if (!componentEdges.has(`${from.component} -> ${to.component}`)) {
        found = { rule: 'G1-component-edge', message: `import not in lending-components: ${from.component} -> ${to.component}` }
      } else if (to.role !== 'face') {
        found = { rule: 'G1-past-face', message: `import past index.ts: ${target}` }
      }
    }

    if (
      found === null &&
      from.module === 'lending' &&
      from.component !== null &&
      (to.module === 'catalogue' || to.module === 'commons')
    ) {
      if (!componentEdges.has(`${from.component} -> ${to.module}`)) {
        found = { rule: 'G1-component-edge', message: `import not in lending-components: ${from.component} -> ${to.module}` }
      }
    }

    if (found !== null) {
      violations.push({
        gate: 'G1',
        file: relativeName(edge.from, srcDir),
        line: edge.line,
        ...found,
      })
    }
  }

  for (const cycle of findCycles(graph)) {
    const names = cycle.map((file) => relativeName(file, srcDir))
    violations.push({
      gate: 'G1',
      rule: 'G1-cycle',
      file: elementAt(names, 0),
      line: 1,
      message: `value-import cycle: ${names.join(', ')}`,
    })
  }

  return sortViolations(violations)
}
