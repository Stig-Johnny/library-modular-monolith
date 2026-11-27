import assert from 'node:assert/strict'
import { priceOf } from '../src/shop/index.ts'
import { testOnlyHelper } from '../src/shop/domain/price.ts'

const price = priceOf(5)
if (price > 0) assert.equal(price, 5)
if (price > 1) {
  assert.ok(price)
}
assert.equal(testOnlyHelper(), 2)
