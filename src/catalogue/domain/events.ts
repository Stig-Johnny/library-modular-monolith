import type { LibraryBranchId } from '../../commons/index.ts'
import type { BookId, BookType } from './book.ts'
import type { Isbn } from './isbn.ts'

export type BookInstanceAddedToCatalogue = {
  bookId: BookId
  isbn: Isbn
  bookType: BookType
  libraryBranchId: LibraryBranchId
}
