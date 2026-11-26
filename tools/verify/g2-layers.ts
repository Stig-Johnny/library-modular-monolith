import { existsSync } from 'node:fs'

import {
  loadContracts,
  requireContract,
  type Contract,
} from './contracts.ts'
import {
  ImportError,
  buildImportGraph,
  type ImportGraph,
} from './imports.ts'
import { locate, relativeName, type Location } from './layout.ts'
import type { Violation } from './g1-modules.ts'

function edgeSet(contract: Contract, name: string): Set<string> {
  if (contract.kind !== 'flowchart') {
    throw new Error(`contract ${name} is not a flowchart`)
  }
  return new Set(contract.edges.map((edge) => `${edge.from} -> ${edge.to}`))
}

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
  return `built-in not allowed in ${where.role}: ${target}`
}

/** Check the import graph against the layers contract. */
export function checkLayers(srcDir: string, contractsDir: string): Violation[] {
  if (!existsSync(srcDir)) return []

  const contracts = loadContracts(contractsDir)
  const layerEdges = edgeSet(
    requireContract(contracts, 'flowchart', 'layers'),
    'layers',
  )

  let graph: ImportGraph
  try {
    graph = buildImportGraph(srcDir)
  } catch (error) {
    if (error instanceof ImportError) {
      const prefix = `${error.file}:${error.line}: `
      const message = error.message.startsWith(prefix)
        ? error.message.slice(prefix.length)
        : error.message
      return [
        {
          gate: 'G2',
          file: relativeName(error.file, srcDir),
          line: error.line,
          message,
        },
      ]
    }
    throw error
  }

  const violations: Violation[] = []

  for (const edge of graph.edges) {
    const from: Location | null = locate(edge.from, srcDir)
    if (from === null) continue

    let message: string | null = null

    if (edge.to.startsWith('node:')) {
      message = builtinViolation(from, edge.to, edge.typeOnly)
    } else {
      const to: Location | null = locate(edge.to, srcDir)
      if (
        to !== null &&
        from.role === 'layer' &&
        from.module === to.module &&
        from.component === to.component
      ) {
        if (to.role === 'face') {
          message = `layer imports its own index.ts: ${relativeName(edge.to, srcDir)}`
        } else if (
          to.role === 'layer' &&
          from.layer !== to.layer &&
          !layerEdges.has(`${from.layer} -> ${to.layer}`)
        ) {
          message = `import not in layers: ${from.layer} -> ${to.layer} (${from.component})`
        }
      }
    }

    if (message !== null) {
      violations.push({
        gate: 'G2',
        file: relativeName(edge.from, srcDir),
        line: edge.line,
        message,
      })
    }
  }

  violations.sort((left, right) => {
    if (left.file < right.file) return -1
    if (left.file > right.file) return 1
    return left.line - right.line
  })

  return violations
}
