import assert from 'node:assert/strict'
import test from 'node:test'

import { err, ok, valueOrThrow, ValidationError } from '../../src/commons/index.ts'

test('valueOrThrow returns the value of an ok result', () => {
  assert.equal(valueOrThrow(ok('book-1')), 'book-1')
})

test('valueOrThrow throws the error of a failed result, so a corrupt stored value is loud', () => {
  const error = new ValidationError('bookId', 'bookId must not be empty')
  assert.throws(() => valueOrThrow(err(error)), (thrown: unknown) => thrown === error)
})
