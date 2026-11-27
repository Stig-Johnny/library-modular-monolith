// Flow: docs/architecture/flows/duplicate-hold.md. Final state only (J06). Two patrons place a
// hold while nothing is delivered, so both decisions see the copy as available: a duplicate
// without a race (verification README, "Concurrency: two different tests", test 1).
import assert from 'node:assert/strict'
import test from 'node:test'

import { addCopy, DAY, openTestLibrary } from '../support/library.ts'

test('S18/S19/F2: after a stale-view duplicate, A holds the book, B holds nothing, and the sheet shows A active and B canceled', () => {
  const { library, clock } = openTestLibrary()
  const copy = addCopy(library, { isbn: '0321125215', bookType: 'Circulating', libraryBranchId: 'branch-1' })
  library.drain()
  const first = library.lending.createPatron({ patronType: 'Regular' }).patronId
  const second = library.lending.createPatron({ patronType: 'Regular' }).patronId

  assert.ok(library.lending.placeOnHold({ patronId: first, bookId: copy, holdDays: 3 }).ok)
  assert.ok(library.lending.placeOnHold({ patronId: second, bookId: copy, holdDays: 3 }).ok)
  library.drain()

  const till = clock.now() + 3 * DAY
  assert.notEqual(library.lending.findBookOnHold(copy, first), null)
  assert.equal(library.lending.findBookOnHold(copy, second), null)
  assert.deepEqual(library.lending.patronHolds(first), [{ bookId: copy, libraryBranchId: 'branch-1', till }])
  assert.deepEqual(library.lending.patronHolds(second), [])
  assert.deepEqual(library.lending.sheetHolds(), [
    { bookId: copy, patronId: first, libraryBranchId: 'branch-1', till, status: 'Active' },
    { bookId: copy, patronId: second, libraryBranchId: 'branch-1', till, status: 'Canceled' },
  ].sort((a, b) => (a.patronId < b.patronId ? -1 : 1)))
  library.close()
})
