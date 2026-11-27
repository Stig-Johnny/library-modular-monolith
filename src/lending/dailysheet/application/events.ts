import { bookIdOf, type BookId } from '../../../catalogue/index.ts'
import {
  eventField,
  libraryBranchIdOf,
  nullableIntegerField,
  type DomainEvent,
  type LibraryBranchId,
} from '../../../commons/index.ts'
import { patronIdOf, type PatronId } from '../../patron/index.ts'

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

export function parseBookPlacedOnHold(event: DomainEvent): BookPlacedOnHold {
  return {
    ...parseBookAndPatron(event),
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
