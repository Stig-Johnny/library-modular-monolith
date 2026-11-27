import { checkedPrice } from './shop/domain/price.ts'
import { cheapest } from './shop/index.ts'

export const price = cheapest()
export const checked = checkedPrice(1)
