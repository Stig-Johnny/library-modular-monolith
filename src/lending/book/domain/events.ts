import type { BookId } from '../../../catalogue/index.ts'
import type { LibraryBranchId } from '../../../commons/index.ts'
import type { PatronId } from '../../patron/index.ts'

export type BookDuplicateHoldFound = {
  bookId: BookId
  firstPatronId: PatronId
  secondPatronId: PatronId
  libraryBranchId: LibraryBranchId
}
