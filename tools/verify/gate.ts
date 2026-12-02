// Shared by every gate. Review addition (J03): G1 and G2 each carried a copy of edgeSet, the
// ImportError-to-violation block and the sort; one copy lives here so the clone gate (G6) has
// nothing to find.
import { buildImportGraph, type ImportGraph } from './imports.ts'
import { ImportError } from './scanned.ts'
import { relativeName } from './layout.ts'

export { edgeSet } from './engine/node-domain.ts'

export type Violation = {
  gate: 'G1' | 'G2' | 'G3' | 'G4'
  /** The id of the rule it breaks, in tools/verify/rules.ts (D52). */
  rule: string
  file: string
  line: number
  message: string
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
export function graphOrViolation(srcDir: string, gate: Violation['gate'], rule: string): ImportGraph | Violation[]
export function graphOrViolation<Name extends string>(
  srcDir: string, gate: Violation['gate'], rule: string, readGraph: (srcDir: string) => ImportGraph<Name>,
): ImportGraph<Name> | Violation[]
export function graphOrViolation(
  srcDir: string,
  gate: Violation['gate'],
  rule: string,
  readGraph: (srcDir: string) => ImportGraph<string> = buildImportGraph,
): ImportGraph<string> | Violation[] {
  try {
    return readGraph(srcDir)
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
