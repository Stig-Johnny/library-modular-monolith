// Review round 3, N-3: an error class only a test names is still API (how the failure is recognised).
export class StockError extends Error {}

export function reserve(count: number): number {
  if (count < 1) throw new StockError('nothing to reserve')
  return count
}
