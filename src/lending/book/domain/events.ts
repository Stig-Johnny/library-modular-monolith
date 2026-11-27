import type { BookId } from '../../../catalogue/index.ts'
import type { LibraryBranchId } from '../../../commons/index.ts'

export type BookDuplicateHoldFound = {
  bookId: BookId
  firstPatronId: string
  secondPatronId: string
  libraryBranchId: LibraryBranchId
}
