// Flow: docs/architecture/flows/duplicate-hold.md. Two patrons place a hold while nothing is
// delivered, so both decisions see the copy as available: a duplicate without a race (verification
// README, "Concurrency: two different tests", test 1). The recorder logs the flow (G5) and the test
// compares it with the diagram inline (D45); the final state is asserted as well.
import assert from 'node:assert/strict'
import test from 'node:test'

import { addCopy, DAY, flowDifferences, openTestLibrary } from '../support/library.ts'

test('S18/S19/F2: after a stale-view duplicate, A holds the book, B holds nothing, and the sheet shows A active and B canceled', () => {
  const { library, clock, flowLogDir } = openTestLibrary({ sharedFlowLogs: true })
  const copy = addCopy(library, { isbn: '0321125215', bookType: 'Circulating', libraryBranchId: 'branch-1' })
  library.drain()
  const first = library.lending.createPatron({ patronType: 'Regular' }).patronId
  const second = library.lending.createPatron({ patronType: 'Regular' }).patronId

  library.recordFlow('duplicate-hold')
  assert.ok(library.lending.placeOnHold({ patronId: first, bookId: copy, holdDays: 3 }).ok)
  assert.ok(library.lending.placeOnHold({ patronId: second, bookId: copy, holdDays: 3 }).ok)
  library.drain()

  assert.deepEqual(flowDifferences(flowLogDir, 'duplicate-hold'), [])
  // The log has no patron identity, so B's whole publication before A's records the same as A's
  // before B's; this assertion (A holds the book) is what catches that swap (review F6).
  assert.notEqual(library.lending.findBookOnHold(copy, first), null)

  const till = clock.now() + 3 * DAY
  assert.equal(library.lending.findBookOnHold(copy, second), null)
  assert.deepEqual(library.lending.patronHolds(first), [{ bookId: copy, libraryBranchId: 'branch-1', till }])
  assert.deepEqual(library.lending.patronHolds(second), [])
  assert.deepEqual(library.lending.sheetHolds(), [
    { bookId: copy, patronId: first, libraryBranchId: 'branch-1', till, status: 'Active' },
    { bookId: copy, patronId: second, libraryBranchId: 'branch-1', till, status: 'Canceled' },
  ].sort((a, b) => (a.patronId < b.patronId ? -1 : 1)))
  library.close()
})
