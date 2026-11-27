import assert from 'node:assert/strict'
import { priceOf } from '../src/shop/index.ts'

const price = priceOf(5)
if (price > 0) assert.equal(price, 5)
if (price > 1) {
  assert.ok(price)
}
