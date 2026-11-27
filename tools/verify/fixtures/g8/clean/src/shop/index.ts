import { priceOf as makePrice, SIZES } from './domain/price.ts'
import type * as Prices from './domain/price.ts'

export function cheapest(): Prices.Price {
  return makePrice(SIZES.length)
}
