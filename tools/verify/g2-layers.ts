import { existsSync } from 'node:fs'

import { loadContracts } from './contracts.ts'
import { edgeSet, graphOrViolation, parserReader, sortViolations, type SourceReader, type Violation } from './gate.ts'
import { locate, relativeName, type Location } from './layout.ts'

/** Why a built-in is not allowed at a location, or null when it is allowed. */
function builtinViolation(
  where: Location,
  target: string,
  typeOnly: boolean,
): string | null {
  if (where.role === 'layer') {
    if (where.layer === 'infrastructure') {
      if (target === 'node:sqlite') {
        return typeOnly
          ? null
          : 'node:sqlite only as import type in infrastructure'
      }
      return `built-in not allowed in infrastructure: ${target}`
    }
    if (where.layer === 'web' && target === 'node:http') return null
    return `built-in not allowed in ${where.layer}: ${target}`
  }

  if (where.role === 'factory' && target === 'node:sqlite') return null
  // D46: main.ts alone writes the flow logs (G5), so it alone may use node:fs.
  if (where.role === 'main' && target === 'node:fs') return null
  return `built-in not allowed in ${where.role}: ${target}`
}

/** Check the import graph against the layers contract (`reader`: see gate.ts). */
export function checkLayers(srcDir: string, contractsDir: string, reader: SourceReader = parserReader): Violation[] {
  if (!existsSync(srcDir)) return []

  const contracts = loadContracts(contractsDir)
  const layerEdges = edgeSet(contracts, 'layers')

  const graph = graphOrViolation(srcDir, 'G2', 'G2-scan', reader)
  if (Array.isArray(graph)) return graph

  const violations: Violation[] = []

  for (const edge of graph.edges) {
    const from: Location | null = locate(edge.from, srcDir)
    if (from === null) continue

    let found: { rule: string; message: string } | null = null

    if (edge.to.startsWith('node:')) {
      const message =
        from.role === 'factory' && edge.kind === 'export' && edge.to === 'node:sqlite'
          ? 'database.ts may not re-export node:sqlite'
          : builtinViolation(from, edge.to, edge.typeOnly)
      if (message !== null) found = { rule: 'G2-builtin', message }
    } else {
      const to: Location | null = locate(edge.to, srcDir)
      if (
        to !== null &&
        from.role === 'layer' &&
        from.module === to.module &&
        from.component === to.component
      ) {
        if (to.role === 'face') {
          found = { rule: 'G2-own-face', message: `layer imports its own index.ts: ${relativeName(edge.to, srcDir)}` }
        } else if (
          to.role === 'layer' &&
          from.layer !== to.layer &&
          !layerEdges.has(`${from.layer} -> ${to.layer}`)
        ) {
          found = { rule: 'G2-layer-edge', message: `import not in layers: ${from.layer} -> ${to.layer} (${from.component})` }
        }
      }
    }

    if (found !== null) {
      violations.push({
        gate: 'G2',
        file: relativeName(edge.from, srcDir),
        line: edge.line,
        ...found,
      })
    }
  }

  return sortViolations(violations)
}
