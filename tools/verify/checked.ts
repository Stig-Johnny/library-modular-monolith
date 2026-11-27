// Two helpers for values the scanner knows are present but the type system cannot see
// (noUncheckedIndexedAccess). A miss is a bug in the gate, never a violation in src/, so it throws
// rather than falling back to a default that would change what a gate reports.

/** The element at an index the caller has already bounded; throws when it is missing. */
export function elementAt<T>(items: readonly T[], index: number): T {
  const item = items[index]
  if (item === undefined) {
    throw new Error(`internal: no element at index ${index} of ${items.length}`)
  }
  return item
}

/** A capture group that always takes part in the match; throws when it did not. */
export function group(match: RegExpExecArray, index: number): string {
  const value = match[index]
  if (value === undefined) {
    throw new Error(`internal: capture group ${index} did not take part in the match`)
  }
  return value
}
