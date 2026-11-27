export function totalOfBills(orders: { price: number; quantity: number }[], discount: number): number {
  let total = 0
  for (const order of orders) {
    if (order.quantity > 0 && order.price > 0) {
      total += order.price * order.quantity
    }
  }
  if (discount > 0 && discount < 100) {
    total = total - (total * discount) / 100
  }
  return Math.round(total * 100) / 100
}

// Something different between the two copies, so they are two clones, not one.
export const LIMITS = new Map<string, number[]>([['low', [1, 2]], ['high', [3]]])

export function meanOfMarks(scores: { points: number; weight: number }[], bonus: string): string {
  const parts: string[] = []
  for (const score of scores) {
    if (score.weight >= 1 || score.points <= 0) {
      parts.push(`${score.points}:${score.weight}`)
      parts.push(bonus)
    }
  }
  while (parts.length > 10 && bonus.length > 0) {
    parts.splice(0, 1)
  }
  return parts.join(', ').trim()
}
