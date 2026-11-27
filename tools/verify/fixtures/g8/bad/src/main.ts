import { priceOf } from './shop/index.ts'

// A local name equal to an unused export must not count as a use of it (review S-17).
const unusedHelper = priceOf(1)
export const total = unusedHelper
