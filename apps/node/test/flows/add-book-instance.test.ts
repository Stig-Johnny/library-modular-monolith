// Flow: docs/architecture/flows/add-book-instance.md. Final state only (J06); the recorder (G5)
// compares the event order in J07.
import assert from 'node:assert/strict'
import test from 'node:test'

import { addCopy, openTestLibrary } from '../support/library.ts'

test('S3/F6: a copy added to the catalogue becomes available in lending at the branch it was added to', () => {
  const { library } = openTestLibrary()
  const copy = addCopy(library, { isbn: '0321125215', bookType: 'Restricted', libraryBranchId: 'branch-7' })

  library.drain()

  assert.deepEqual(library.lending.findAvailableBook(copy), {
    bookId: copy,
    bookType: 'Restricted',
    libraryBranchId: 'branch-7',
  })
  library.close()
})

test('Event delivery: a copy is not available in lending before its event is delivered', () => {
  const { library } = openTestLibrary()
  const copy = addCopy(library, { isbn: '0321125215', bookType: 'Circulating', libraryBranchId: 'branch-1' })

  assert.equal(library.lending.findAvailableBook(copy), null)
  library.close()
})
