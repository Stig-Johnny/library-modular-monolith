// Shared by every gate. Review addition (J03): G1 and G2 each carried a copy of edgeSet, the
// ImportError-to-violation block and the sort; one copy lives here so the clone gate (G6) has
// nothing to find.
import { requireContract, type Contract } from './contracts.ts'
import { ImportError, buildImportGraph, scanSource, tokenize, type ImportGraph, type Scanned, type Token } from './imports.ts'
import { relativeName } from './layout.ts'

export type Violation = {
  gate: 'G1' | 'G2' | 'G3' | 'G4'
  /** The id of the rule it breaks, in tools/verify/rules.ts (D52). */
  rule: string
  file: string
  line: number
  message: string
}

/**
 * How a gate reads one source file: what scanSource reads, and the token stream. The gates always use the hand
 * scanner (handReader); V-6's equivalence test (step 3) also passes the parser's (source.ts) to compare results.
 */
export type SourceReader = {
  scan: (source: string, file: string) => Scanned
  tokens: (source: string, file: string) => Token[]
}

/** The hand scanner (imports.ts): what every gate reads until V-6 step 4. */
export const handReader: SourceReader = {
  scan: scanSource,
  tokens: (source, file) => tokenize(source, file).tokens,
}

/** The edges of a flowchart contract as "from -> to" strings. */
export function edgeSet(contracts: Contract[], name: string): Set<string> {
  const contract = requireContract(contracts, 'flowchart', name)
  if (contract.kind !== 'flowchart') {
    throw new Error(`contract ${name} is not a flowchart`)
  }
  return new Set(contract.edges.map((edge) => `${edge.from} -> ${edge.to}`))
}

/** A scanner error (ImportError) as a location and message relative to `base`; rethrows anything else. */
export function scanFailure(
  error: unknown,
  base: string,
): { file: string; line: number; message: string } {
  if (!(error instanceof ImportError)) throw error
  const prefix = `${error.file}:${error.line}: `
  const message = error.message.startsWith(prefix)
    ? error.message.slice(prefix.length)
    : error.message
  return { file: relativeName(error.file, base), line: error.line, message }
}

/** Build the import graph, or return the scanner's error as the gate's only violation, under `rule`. */
export function graphOrViolation(
  srcDir: string,
  gate: Violation['gate'],
  rule: string,
  reader: SourceReader = handReader,
): ImportGraph | Violation[] {
  try {
    return buildImportGraph(srcDir, reader.scan)
  } catch (error) {
    return [{ gate, rule, ...scanFailure(error, srcDir) }]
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
