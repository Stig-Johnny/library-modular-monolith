import { bookIdOf, type BookId } from '../../../catalogue/index.ts'
import {
  libraryBranchIdOf,
  MalformedEvent,
  type DomainEvent,
  type LibraryBranchId,
} from '../../../commons/index.ts'
import { patronIdOf, type PatronId } from '../domain/index.ts'

export type DuplicateHoldFound = {
  bookId: BookId
  firstPatronId: PatronId
  secondPatronId: PatronId
  libraryBranchId: LibraryBranchId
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

function patronIdOfEvent(event: DomainEvent, field: string): PatronId {
  const patronId = patronIdOf(textOf(event, field))
  if (!patronId.ok) throw malformed(event, field, patronId.error.message)
  return patronId.value
}

function libraryBranchIdOfEvent(event: DomainEvent): LibraryBranchId {
  const libraryBranchId = libraryBranchIdOf(textOf(event, 'libraryBranchId'))
  if (!libraryBranchId.ok) {
    throw malformed(event, 'libraryBranchId', libraryBranchId.error.message)
  }
  return libraryBranchId.value
}

export function parseBookDuplicateHoldFound(
  event: DomainEvent,
): DuplicateHoldFound {
  return {
    bookId: bookIdOfEvent(event),
    firstPatronId: patronIdOfEvent(event, 'firstPatronId'),
    secondPatronId: patronIdOfEvent(event, 'secondPatronId'),
    libraryBranchId: libraryBranchIdOfEvent(event),
  }
}
