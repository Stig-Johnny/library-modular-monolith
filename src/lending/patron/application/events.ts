import { bookIdOf, type BookId } from '../../../catalogue/index.ts'
import {
  eventField,
  libraryBranchIdOf,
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
