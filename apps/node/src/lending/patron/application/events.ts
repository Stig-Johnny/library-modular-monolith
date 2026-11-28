import { bookIdOf, type BookId } from '../../../catalogue/index.ts'
import {
  eventField,
  libraryBranchIdOf,
  nullableIntegerField,
  type DomainEvent,
  type LibraryBranchId,
} from '../../../commons/index.ts'
import { patronIdOf, type PatronId } from '../domain/index.ts'

type DuplicateHoldFound = {
  bookId: BookId
  firstPatronId: PatronId
  secondPatronId: PatronId
  libraryBranchId: LibraryBranchId
}

type BookPlacedOnHold = {
  bookId: BookId
  patronId: PatronId
  libraryBranchId: LibraryBranchId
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

export function parseBookDuplicateHoldFound(
  event: DomainEvent,
): DuplicateHoldFound {
  return {
    bookId: eventField(event, 'bookId', bookIdOf),
    firstPatronId: eventField(event, 'firstPatronId', patronIdOf),
    secondPatronId: eventField(event, 'secondPatronId', patronIdOf),
    libraryBranchId: eventField(event, 'libraryBranchId', libraryBranchIdOf),
  }
}

export function parseBookPlacedOnHold(event: DomainEvent): BookPlacedOnHold {
  return {
    bookId: eventField(event, 'bookId', bookIdOf),
    patronId: eventField(event, 'patronId', patronIdOf),
    libraryBranchId: eventField(event, 'libraryBranchId', libraryBranchIdOf),
    till: nullableIntegerField(event, 'till'),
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
