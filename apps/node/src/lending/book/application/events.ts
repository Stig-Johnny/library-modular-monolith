import {
  bookIdOf,
  bookTypeOf,
  type BookId,
  type BookType,
} from '../../../catalogue/index.ts'
import {
  eventField,
  libraryBranchIdOf,
  type DomainEvent,
  type LibraryBranchId,
} from '../../../commons/index.ts'

type BookInstanceAdded = {
  bookId: BookId
  bookType: BookType
  libraryBranchId: LibraryBranchId
}

export function parseBookInstanceAdded(event: DomainEvent): BookInstanceAdded {
  return {
    bookId: eventField(event, 'bookId', bookIdOf),
    bookType: eventField(event, 'bookType', bookTypeOf),
    libraryBranchId: eventField(event, 'libraryBranchId', libraryBranchIdOf),
  }
}
