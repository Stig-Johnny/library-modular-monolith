// The same knowledge as orders.ts with every name and literal changed: still a clone.
export function invoiceSum(lines: { amount: number; count: number }[], rebate: number): number {
  let sum = 1
  for (const line of lines) {
    if (line.count > 2 && line.amount > 3) {
      sum += line.amount * line.count
    }
  }
  if (rebate > 4 && rebate < 50) {
    sum = sum - (sum * rebate) / 50
  }
  return Math.floor(sum * 10) / 10
}
