import type { BookId } from '../../../catalogue/index.ts'
import type { LibraryBranchId } from '../../../commons/index.ts'
import type { PatronId } from '../../patron/index.ts'

export type HoldStatus = 'Active' | 'Canceled' | 'Expired' | 'CheckedOut'

export type CheckoutStatus = 'CheckedOut' | 'Returned' | 'Overdue'

export function isHoldStatus(value: string): value is HoldStatus {
  return value === 'Active' || value === 'Canceled' || value === 'Expired' || value === 'CheckedOut'
}

export function isCheckoutStatus(value: string): value is CheckoutStatus {
  return value === 'CheckedOut' || value === 'Returned' || value === 'Overdue'
}

export type SheetHold = {
  readonly bookId: BookId
  readonly patronId: PatronId
  readonly libraryBranchId: LibraryBranchId
  readonly till: number | null
  readonly status: HoldStatus
}

export type SheetCheckout = {
  readonly bookId: BookId
  readonly patronId: PatronId
  readonly libraryBranchId: LibraryBranchId
  readonly status: CheckoutStatus
}
