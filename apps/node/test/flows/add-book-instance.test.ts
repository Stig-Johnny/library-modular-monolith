// Flow: docs/architecture/flows/add-book-instance.md. The recorder logs the flow (G5) and the test
// compares it with the diagram inline (D45); the final state is asserted as well.
import assert from 'node:assert/strict'
import test from 'node:test'

import { addBook, addCopy, addInstance, flowDifferences, openTestLibrary } from '../support/library.ts'

test('S3/F6: a copy added to the catalogue becomes available in lending at the branch it was added to', () => {
  const { library, flowLogDir } = openTestLibrary({ sharedFlowLogs: true })
  // AddBook is setup: the diagram starts at AddBookInstance.
  addBook(library, '0321125215')

  library.recordFlow('add-book-instance')
  const copy = addInstance(library, { isbn: '0321125215', bookType: 'Restricted', libraryBranchId: 'branch-7' })
  library.drain()

  assert.deepEqual(flowDifferences(flowLogDir, 'add-book-instance'), [])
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
