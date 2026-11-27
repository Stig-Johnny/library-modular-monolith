import type { BookId } from '../../../catalogue/index.ts'
import type { LibraryBranchId } from '../../../commons/index.ts'
import type { PatronId } from './patron-id.ts'
import type { PatronType } from './patron.ts'

export type PatronCreated = {
  patronId: PatronId
  patronType: PatronType
}

export type BookPlacedOnHold = {
  patronId: PatronId
  bookId: BookId
  libraryBranchId: LibraryBranchId
  till: number | null
}

export type MaximumNumberOfHoldsReached = {
  patronId: PatronId
  numberOfHolds: number
}

export type BookHoldCanceled = {
  patronId: PatronId
  bookId: BookId
  libraryBranchId: LibraryBranchId
  reason: 'duplicate'
}

// A missing book has no branch, so the failure carries the branch only when one is known.
export type BookHoldFailed = {
  patronId: PatronId
  bookId: BookId
  libraryBranchId: LibraryBranchId | null
  reason: string
}
