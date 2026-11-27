import type { DomainEvent } from '../../../commons/index.ts'
import {
  parseBookAndPatron,
  parseBookPatronAndBranch,
  parseBookPlacedOnHold,
} from './events.ts'
import type { ApplicationPorts } from './ports.ts'

type HoldStatusChange = 'Canceled' | 'Expired'
type CheckoutStatusChange = 'Returned' | 'Overdue'

function changeHoldStatus(
  event: DomainEvent,
  ports: ApplicationPorts,
  status: HoldStatusChange,
): void {
  const { bookId, patronId } = parseBookAndPatron(event)
  ports.sheet.changeHoldStatus(bookId, patronId, status)
}

function changeCheckoutStatus(
  event: DomainEvent,
  ports: ApplicationPorts,
  status: CheckoutStatusChange,
): void {
  const { bookId, patronId } = parseBookAndPatron(event)
  ports.sheet.changeCheckoutStatus(bookId, patronId, status)
}

export function onBookPlacedOnHold(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  const { libraryBranchId, ...hold } = parseBookPlacedOnHold(event)
  if (libraryBranchId === null) return
  ports.sheet.saveHold({ ...hold, libraryBranchId, status: 'Active' })
}

export function onBookHoldCanceled(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  changeHoldStatus(event, ports, 'Canceled')
}

export function onBookHoldExpired(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  changeHoldStatus(event, ports, 'Expired')
}

export function onBookCheckedOut(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  const checkedOut = parseBookPatronAndBranch(event)
  ports.sheet.changeHoldStatus(
    checkedOut.bookId,
    checkedOut.patronId,
    'CheckedOut',
  )
  ports.sheet.saveCheckout({ ...checkedOut, status: 'CheckedOut' })
}

export function onBookReturned(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  changeCheckoutStatus(event, ports, 'Returned')
}

export function onOverdueCheckoutRegistered(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  // F5: the update is idempotent, so a second registration leaves the row Overdue.
  changeCheckoutStatus(event, ports, 'Overdue')
}
