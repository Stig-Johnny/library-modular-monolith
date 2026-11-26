import { existsSync } from 'node:fs'

import { loadContracts } from './contracts.ts'
import { findCycles } from './imports.ts'
import { edgeSet, graphOrViolation, sortViolations, type Violation } from './gate.ts'
import { locate, relativeName, type Location } from './layout.ts'

export type { Violation } from './gate.ts'

function isModuleFace(module: string, target: string): boolean {
  if (module === 'catalogue') return target === 'catalogue/index.ts'
  if (module === 'lending') return target === 'lending/index.ts'
  return false
}

/** Check the import graph against the modules and lending-components contracts. */
export function checkModules(srcDir: string, contractsDir: string): Violation[] {
  if (!existsSync(srcDir)) return []

  const contracts = loadContracts(contractsDir)
  const moduleEdges = edgeSet(contracts, 'modules')
  const componentEdges = edgeSet(contracts, 'lending-components')

  const graph = graphOrViolation(srcDir, 'G1')
  if (Array.isArray(graph)) return graph

  const violations: Violation[] = []

  for (const file of graph.files) {
    if (locate(file, srcDir) === null) {
      violations.push({
        gate: 'G1',
        file: relativeName(file, srcDir),
        line: 1,
        message: 'file outside the source layout',
      })
    }
  }

  for (const edge of graph.edges) {
    if (edge.to.startsWith('node:')) continue

    const from: Location | null = locate(edge.from, srcDir)
    const to: Location | null = locate(edge.to, srcDir)
    if (from === null || to === null) continue

    const target = relativeName(edge.to, srcDir)
    let message: string | null = null

    if (from.module !== to.module) {
      if (!moduleEdges.has(`${from.module} -> ${to.module}`)) {
        message = `import not in modules: ${from.module} -> ${to.module}`
      } else if (to.role === 'factory') {
        message = `database.ts of another module: ${target}`
      } else if (
        to.module !== 'commons' &&
        !isModuleFace(to.module, target)
      ) {
        message = `import past index.ts: ${target}`
      }
    }

    if (
      message === null &&
      from.module === 'lending' &&
      to.module === 'lending' &&
      from.component !== to.component
    ) {
      if (to.role === 'factory') {
        // Any file whose module is lending may import lending/database.ts.
      } else if (
        !componentEdges.has(`${from.component} -> ${to.component}`)
      ) {
        message = `import not in lending-components: ${from.component} -> ${to.component}`
      } else if (to.role !== 'face') {
        message = `import past index.ts: ${target}`
      }
    }

    if (
      message === null &&
      from.module === 'lending' &&
      from.component !== null &&
      from.component !== 'root' &&
      (to.module === 'catalogue' || to.module === 'commons')
    ) {
      if (!componentEdges.has(`${from.component} -> ${to.module}`)) {
        message = `import not in lending-components: ${from.component} -> ${to.module}`
      }
    }

    if (message !== null) {
      violations.push({
        gate: 'G1',
        file: relativeName(edge.from, srcDir),
        line: edge.line,
        message,
      })
    }
  }

  for (const cycle of findCycles(graph)) {
    const names = cycle.map((file) => relativeName(file, srcDir))
    violations.push({
      gate: 'G1',
      file: names[0],
      line: 1,
      message: `value-import cycle: ${names.join(', ')}`,
    })
  }

  return sortViolations(violations)
}
