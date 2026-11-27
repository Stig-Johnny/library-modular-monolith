// Shared by every gate. Review addition (J03): G1 and G2 each carried a copy of edgeSet, the
// ImportError-to-violation block and the sort; one copy lives here so the clone gate (G6) has
// nothing to find.
import { requireContract, type Contract } from './contracts.ts'
import { ImportError, buildImportGraph, type ImportGraph } from './imports.ts'
import { relativeName } from './layout.ts'

export type Violation = {
  gate: 'G1' | 'G2' | 'G3' | 'G4'
  file: string
  line: number
  message: string
}

/** The edges of a flowchart contract as "from -> to" strings. */
export function edgeSet(contracts: Contract[], name: string): Set<string> {
  const contract = requireContract(contracts, 'flowchart', name)
  if (contract.kind !== 'flowchart') {
    throw new Error(`contract ${name} is not a flowchart`)
  }
  return new Set(contract.edges.map((edge) => `${edge.from} -> ${edge.to}`))
}

/** Build the import graph, or return the scanner's error as the gate's only violation. */
export function graphOrViolation(
  srcDir: string,
  gate: Violation['gate'],
): ImportGraph | Violation[] {
  try {
    return buildImportGraph(srcDir)
  } catch (error) {
    if (!(error instanceof ImportError)) throw error
    const prefix = `${error.file}:${error.line}: `
    const message = error.message.startsWith(prefix)
      ? error.message.slice(prefix.length)
      : error.message
    return [{ gate, file: relativeName(error.file, srcDir), line: error.line, message }]
  }
}

/** Violations in report order: by file, then line. */
export function sortViolations(violations: Violation[]): Violation[] {
  return violations.sort((left, right) => {
    if (left.file < right.file) return -1
    if (left.file > right.file) return 1
    return left.line - right.line
  })
}
