import assert from 'node:assert/strict'
import { cheapest } from '../src/shop/index.ts'
import { StockError } from '../src/shop/stock/stock.ts'

const price = cheapest()
if (price < 0) assert.fail('a price is never negative')
assert.equal(price, 2)
assert.ok(new StockError('x') instanceof Error)
