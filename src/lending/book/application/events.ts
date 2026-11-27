import {
  bookIdOf,
  bookTypeOf,
  type BookId,
  type BookType,
} from '../../../catalogue/index.ts'
import {
  eventField,
  libraryBranchIdOf,
  MalformedEvent,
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

function tillOf(event: DomainEvent): number | null {
  if (!Object.hasOwn(event.payload, 'till')) {
    throw new MalformedEvent(
      event.type,
      event.eventId,
      'till',
      'till must be a number or null',
    )
  }
  const value = event.payload['till']
  if (value === null) return null
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value
  throw new MalformedEvent(
    event.type,
    event.eventId,
    'till',
    'till must be a number or null',
  )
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
    bookId: eventField(event, 'bookId', bookIdOf),
    patronId: eventField(event, 'patronId', patronIdOf),
    till: tillOf(event),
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
