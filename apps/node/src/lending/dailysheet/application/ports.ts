import type { BookId } from '../../../catalogue/index.ts'
import type { PatronId } from '../../patron/index.ts'
import type {
  CheckoutStatus,
  HoldStatus,
  SheetCheckout,
  SheetHold,
} from '../domain/index.ts'

export type Sheet = {
  saveHold(hold: SheetHold): void
  changeHoldStatus(
    bookId: BookId,
    patronId: PatronId,
    status: HoldStatus,
  ): void
  saveCheckout(checkout: SheetCheckout): void
  changeCheckoutStatus(
    bookId: BookId,
    patronId: PatronId,
    status: CheckoutStatus,
  ): void
}

export type ApplicationPorts = {
  sheet: Sheet
}
