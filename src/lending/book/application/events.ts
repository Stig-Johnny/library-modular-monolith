import {
  bookIdOf,
  bookTypeOf,
  type BookId,
  type BookType,
} from '../../../catalogue/index.ts'
import {
  libraryBranchIdOf,
  MalformedEvent,
  type DomainEvent,
  type LibraryBranchId,
} from '../../../commons/index.ts'

type BookInstanceAdded = {
  bookId: BookId
  bookType: BookType
  libraryBranchId: LibraryBranchId
}

type BookPlacedOnHold = {
  bookId: BookId
  patronId: string
  till: number | null
}

type BookHoldReleased = {
  bookId: BookId
  patronId: string
}

type BookCheckedOut = {
  bookId: BookId
  patronId: string
}

type BookReturned = {
  bookId: BookId
}

function malformed(
  event: DomainEvent,
  field: string,
  reason: string,
): MalformedEvent {
  return new MalformedEvent(event.type, event.eventId, field, reason)
}

function textOf(event: DomainEvent, field: string): string {
  const value = event.payload[field]
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw malformed(event, field, `${field} must be a non-empty string`)
  }
  return value
}

function bookIdOfEvent(event: DomainEvent): BookId {
  const bookId = bookIdOf(textOf(event, 'bookId'))
  if (!bookId.ok) throw malformed(event, 'bookId', bookId.error.message)
  return bookId.value
}

function bookTypeOfEvent(event: DomainEvent): BookType {
  const bookType = bookTypeOf(textOf(event, 'bookType'))
  if (!bookType.ok) throw malformed(event, 'bookType', bookType.error.message)
  return bookType.value
}

function libraryBranchIdOfEvent(event: DomainEvent): LibraryBranchId {
  const libraryBranchId = libraryBranchIdOf(
    textOf(event, 'libraryBranchId'),
  )
  if (!libraryBranchId.ok) {
    throw malformed(event, 'libraryBranchId', libraryBranchId.error.message)
  }
  return libraryBranchId.value
}

function tillOf(event: DomainEvent): number | null {
  if (!Object.hasOwn(event.payload, 'till')) {
    throw malformed(event, 'till', 'till must be a number or null')
  }
  const value = event.payload['till']
  if (value === null) return null
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value
  throw malformed(event, 'till', 'till must be a number or null')
}

export function parseBookInstanceAdded(event: DomainEvent): BookInstanceAdded {
  return {
    bookId: bookIdOfEvent(event),
    bookType: bookTypeOfEvent(event),
    libraryBranchId: libraryBranchIdOfEvent(event),
  }
}

export function parseBookPlacedOnHold(event: DomainEvent): BookPlacedOnHold {
  return {
    bookId: bookIdOfEvent(event),
    patronId: textOf(event, 'patronId'),
    till: tillOf(event),
  }
}

export function parseBookHoldCanceled(event: DomainEvent): BookHoldReleased {
  return {
    bookId: bookIdOfEvent(event),
    patronId: textOf(event, 'patronId'),
  }
}

export function parseBookHoldExpired(event: DomainEvent): BookHoldReleased {
  return {
    bookId: bookIdOfEvent(event),
    patronId: textOf(event, 'patronId'),
  }
}

export function parseBookCheckedOut(event: DomainEvent): BookCheckedOut {
  return {
    bookId: bookIdOfEvent(event),
    patronId: textOf(event, 'patronId'),
  }
}

export function parseBookReturned(event: DomainEvent): BookReturned {
  return { bookId: bookIdOfEvent(event) }
}
