import type { BookId, BookType } from '../../../catalogue/index.ts'
import {
  err,
  ok,
  ValidationError,
  type LibraryBranchId,
  type Result,
} from '../../../commons/index.ts'
import type { PatronId } from './patron-id.ts'
import type {
  BookPlacedOnHold,
  MaximumNumberOfHoldsReached,
} from './events.ts'

export type PatronType = 'Regular' | 'Researcher'

const MAXIMUM_HOLDS = 5

export type Hold = {
  readonly bookId: BookId
  readonly libraryBranchId: LibraryBranchId
  readonly till: number | null
}

export type OverdueCheckout = {
  readonly bookId: BookId
  readonly libraryBranchId: LibraryBranchId
}

export type Patron = {
  readonly patronId: PatronId
  readonly patronType: PatronType
  readonly holds: readonly Hold[]
  readonly overdueCheckouts: readonly OverdueCheckout[]
  readonly version: number
}

// The part of a book a hold decision needs; the application's AvailableBook is this shape.
export type BookForHold = {
  readonly bookId: BookId
  readonly bookType: BookType
  readonly libraryBranchId: LibraryBranchId
}

export type HoldRejection = {
  readonly reason: string
}

type HoldPlacement = {
  readonly patron: Patron
  readonly bookPlacedOnHold: BookPlacedOnHold
  readonly maximumNumberOfHoldsReached: MaximumNumberOfHoldsReached | null
}

type CancelledHold = {
  readonly patron: Patron
  readonly hold: Hold
}

export function patronTypeOf(
  input: string,
): Result<PatronType, ValidationError> {
  if (input === 'Regular' || input === 'Researcher') return ok(input)
  return err(
    new ValidationError(
      'patronType',
      'patron type must be Regular or Researcher',
    ),
  )
}

export function newPatron(patronId: PatronId, patronType: PatronType): Patron {
  return {
    patronId,
    patronType,
    holds: [],
    overdueCheckouts: [],
    version: 0,
  }
}

// S4: policy 1.
function restrictedBookPolicy(
  patron: Patron,
  book: BookForHold,
): string | null {
  if (patron.patronType === 'Regular' && book.bookType === 'Restricted') {
    return 'Regular patrons cannot hold restricted books'
  }
  return null
}

// S7/S8: policy 2, for every patron type, at the book's branch.
function overdueCheckoutsPolicy(
  patron: Patron,
  book: BookForHold,
): string | null {
  const atBranch = patron.overdueCheckouts.filter(
    (checkout) => checkout.libraryBranchId === book.libraryBranchId,
  )
  if (atBranch.length >= 2) {
    return 'cannot place on hold when there are overdue checkouts'
  }
  return null
}

// S6: policy 3.
function maximumHoldsPolicy(patron: Patron): string | null {
  if (patron.patronType === 'Regular' && patron.holds.length >= MAXIMUM_HOLDS) {
    return 'patron cannot hold more books'
  }
  return null
}

// S9: policy 4.
function openEndedHoldPolicy(
  patron: Patron,
  till: number | null,
): string | null {
  if (patron.patronType === 'Regular' && till === null) {
    return 'regular patron cannot place open ended holds'
  }
  return null
}

export function placeOnHold(
  patron: Patron,
  book: BookForHold,
  till: number | null,
): Result<HoldPlacement, HoldRejection> {
  // S-3: a patron cannot hold the same copy twice.
  if (patron.holds.some((hold) => hold.bookId === book.bookId)) {
    return err({ reason: 'patron already holds this book' })
  }
  const rejections = [
    restrictedBookPolicy(patron, book),
    overdueCheckoutsPolicy(patron, book),
    maximumHoldsPolicy(patron),
    openEndedHoldPolicy(patron, till),
  ]
  for (const rejection of rejections) {
    if (rejection !== null) return err({ reason: rejection })
  }

  const holds = [
    ...patron.holds,
    {
      bookId: book.bookId,
      libraryBranchId: book.libraryBranchId,
      till,
    },
  ]
  const nextPatron: Patron = {
    ...patron,
    holds,
    version: patron.version + 1,
  }
  // S12/F11: only a regular patron reaching exactly five gets the warning.
  const maximumNumberOfHoldsReached =
    patron.patronType === 'Regular' && holds.length === MAXIMUM_HOLDS
      ? { patronId: patron.patronId, numberOfHolds: MAXIMUM_HOLDS }
      : null

  return ok({
    patron: nextPatron,
    bookPlacedOnHold: {
      patronId: patron.patronId,
      bookId: book.bookId,
      libraryBranchId: book.libraryBranchId,
      till,
    },
    maximumNumberOfHoldsReached,
  })
}

export function cancelHold(
  patron: Patron,
  bookId: BookId,
): CancelledHold | null {
  const hold = patron.holds.find((candidate) => candidate.bookId === bookId)
  if (hold === undefined) return null
  return {
    patron: {
      ...patron,
      holds: patron.holds.filter((candidate) => candidate.bookId !== bookId),
      version: patron.version + 1,
    },
    hold,
  }
}
