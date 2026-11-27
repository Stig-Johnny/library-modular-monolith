// Flow: docs/architecture/flows/place-on-hold.md. Final state only (J06).
import assert from 'node:assert/strict'
import test from 'node:test'

import { addCopy, DAY, openTestLibrary } from '../support/library.ts'

test('S5/S16: a hold leaves the patron holding it, the book on hold by that patron, and the sheet showing it active', () => {
  const { library, clock } = openTestLibrary()
  const copy = addCopy(library, { isbn: '0321125215', bookType: 'Circulating', libraryBranchId: 'branch-1' })
  library.drain()
  const { patronId } = library.lending.createPatron({ patronType: 'Regular' })

  const placed = library.lending.placeOnHold({ patronId, bookId: copy, holdDays: 3 })
  assert.ok(placed.ok)
  library.drain()

  const till = clock.now() + 3 * DAY
  assert.deepEqual(library.lending.patronHolds(patronId), [{ bookId: copy, libraryBranchId: 'branch-1', till }])
  assert.notEqual(library.lending.findBookOnHold(copy, patronId), null)
  assert.equal(library.lending.findAvailableBook(copy), null)
  assert.deepEqual(library.lending.sheetHolds(), [
    { bookId: copy, patronId, libraryBranchId: 'branch-1', till, status: 'Active' },
  ])
  library.close()
})

test('S4/F1: a rejected hold changes no state anywhere', () => {
  const { library } = openTestLibrary()
  const copy = addCopy(library, { isbn: '0321125215', bookType: 'Restricted', libraryBranchId: 'branch-1' })
  library.drain()
  const { patronId } = library.lending.createPatron({ patronType: 'Regular' })

  const placed = library.lending.placeOnHold({ patronId, bookId: copy, holdDays: 3 })
  assert.equal(placed.ok, false)
  library.drain()

  assert.deepEqual(library.lending.patronHolds(patronId), [])
  assert.notEqual(library.lending.findAvailableBook(copy), null)
  assert.deepEqual(library.lending.sheetHolds(), [])
  library.close()
})
