export function totalOfOrders(orders: { price: number; quantity: number }[], discount: number): number {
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

export function totalOfReturns(orders: { price: number; quantity: number }[], discount: number): number {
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
