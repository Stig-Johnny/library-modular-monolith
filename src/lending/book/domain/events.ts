import type { BookId } from '../../../catalogue/index.ts'

export type BookDuplicateHoldFound = {
  bookId: BookId
  firstPatronId: string
  secondPatronId: string
  libraryBranchId: string
}
