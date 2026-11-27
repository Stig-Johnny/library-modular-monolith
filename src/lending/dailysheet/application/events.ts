import { bookIdOf, type BookId } from '../../../catalogue/index.ts'
import {
  eventField,
  libraryBranchIdOf,
  MalformedEvent,
  type DomainEvent,
  type LibraryBranchId,
} from '../../../commons/index.ts'
import { patronIdOf, type PatronId } from '../../patron/index.ts'

type BookPlacedOnHold = {
  bookId: BookId
  patronId: PatronId
  libraryBranchId: LibraryBranchId | null
  till: number | null
}

type BookAndPatron = {
  bookId: BookId
  patronId: PatronId
}

type BookPatronAndBranch = {
  bookId: BookId
  patronId: PatronId
  libraryBranchId: LibraryBranchId
}

function tillOf(event: DomainEvent): number | null {
  const value = event.payload['till']
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new MalformedEvent(
      event.type,
      event.eventId,
      'till',
      'till must be a number or null',
    )
  }
  return value
}

// A sheet row has no shape without a branch; a hold event that omits it records nothing.
function branchOf(event: DomainEvent): LibraryBranchId | null {
  if (!Object.hasOwn(event.payload, 'libraryBranchId')) return null
  if (event.payload['libraryBranchId'] === null) return null
  return eventField(event, 'libraryBranchId', libraryBranchIdOf)
}

export function parseBookPlacedOnHold(event: DomainEvent): BookPlacedOnHold {
  return {
    bookId: eventField(event, 'bookId', bookIdOf),
    patronId: eventField(event, 'patronId', patronIdOf),
    libraryBranchId: branchOf(event),
    till: tillOf(event),
  }
}

export function parseBookAndPatron(event: DomainEvent): BookAndPatron {
  return {
    bookId: eventField(event, 'bookId', bookIdOf),
    patronId: eventField(event, 'patronId', patronIdOf),
  }
}

export function parseBookPatronAndBranch(
  event: DomainEvent,
): BookPatronAndBranch {
  return {
    bookId: eventField(event, 'bookId', bookIdOf),
    patronId: eventField(event, 'patronId', patronIdOf),
    libraryBranchId: eventField(event, 'libraryBranchId', libraryBranchIdOf),
  }
}
