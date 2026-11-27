import type { BookId, BookType } from './book.ts'

export type BookInstanceAddedToCatalogue = {
  bookId: BookId
  isbn: string
  bookType: BookType
  libraryBranchId: string
}
