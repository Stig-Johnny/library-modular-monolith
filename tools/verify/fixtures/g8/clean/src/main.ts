import { reserve } from './shop/stock/stock.ts'
import { checkedPrice } from './shop/domain/price.ts'
import { cheapest } from './shop/index.ts'

export const price = cheapest()
export const checked = checkedPrice(1)
export const reserved = reserve(1)
