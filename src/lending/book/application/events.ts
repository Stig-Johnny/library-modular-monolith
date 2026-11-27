import {
  bookIdOf,
  bookTypeOf,
  type BookId,
  type BookType,
} from '../../../catalogue/index.ts'
import {
  eventField,
  libraryBranchIdOf,
  nullableIntegerField,
  type DomainEvent,
  type LibraryBranchId,
} from '../../../commons/index.ts'
import { patronIdOf, type PatronId } from '../../patron/index.ts'

type BookInstanceAdded = {
  bookId: BookId
  bookType: BookType
  libraryBranchId: LibraryBranchId
}

type BookPlacedOnHold = {
  bookId: BookId
  patronId: PatronId
  till: number | null
}

// BookHoldCanceled, BookHoldExpired and BookCheckedOut carry the same two fields for the book.
type BookAndPatron = {
  bookId: BookId
  patronId: PatronId
}

type BookReturned = {
  bookId: BookId
}

export function parseBookInstanceAdded(event: DomainEvent): BookInstanceAdded {
  return {
    bookId: eventField(event, 'bookId', bookIdOf),
    bookType: eventField(event, 'bookType', bookTypeOf),
    libraryBranchId: eventField(event, 'libraryBranchId', libraryBranchIdOf),
  }
}

export function parseBookPlacedOnHold(event: DomainEvent): BookPlacedOnHold {
  return {
    ...parseBookAndPatron(event),
    till: nullableIntegerField(event, 'till'),
  }
}

export function parseBookAndPatron(event: DomainEvent): BookAndPatron {
  return {
    bookId: eventField(event, 'bookId', bookIdOf),
    patronId: eventField(event, 'patronId', patronIdOf),
  }
}

export function parseBookReturned(event: DomainEvent): BookReturned {
  return { bookId: eventField(event, 'bookId', bookIdOf) }
}
