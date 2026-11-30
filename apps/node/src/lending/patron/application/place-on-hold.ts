import type { BookId } from '../../../catalogue/index.ts'
import {
  err,
  ok,
  ValidationError,
  type Result,
} from '../../../commons/index.ts'
import {
  placeOnHold as placeHoldOnPatron,
  type BookHoldFailed,
  type BookPlacedOnHold,
  type HoldRejection,
  type PatronId,
} from '../domain/index.ts'
import type { ApplicationPorts } from './ports.ts'
import { publishPatronEvent } from './publish.ts'

export type PlaceOnHoldInput = {
  patronId: PatronId
  bookId: BookId
  holdDays: number | null
}

export type PlaceOnHoldRejection = HoldRejection | ValidationError

// One home for a rejection the HTTP route must map to 404 (J07-3).
export const PATRON_NOT_FOUND = 'patron not found'

const DAY_IN_MILLISECONDS = 86_400_000
// The original has no bound; without one a request for millions of days makes `till` an unsafe
// integer that every later read of the patron refuses (J07-3 review R1). A year is longer than any
// hold a library gives.
const MAXIMUM_HOLD_DAYS = 365

function publishHoldFailed(
  ports: ApplicationPorts,
  failure: BookHoldFailed,
  correlationId: string,
): void {
  publishPatronEvent(
    ports,
    'BookHoldFailed',
    failure,
    failure.patronId,
    correlationId,
    null,
  )
}

export function placeOnHold(
  input: PlaceOnHoldInput,
  ports: ApplicationPorts,
): Result<BookPlacedOnHold, PlaceOnHoldRejection> {
  const correlationId = ports.ids.next()
  const { holdDays } = input
  if (
    holdDays !== null &&
    (!Number.isSafeInteger(holdDays) ||
      holdDays < 1 ||
      holdDays > MAXIMUM_HOLD_DAYS)
  ) {
    return err(
      new ValidationError(
        'holdDays',
        `holdDays must be a whole number from 1 to ${MAXIMUM_HOLD_DAYS}`,
      ),
    )
  }

  const patron = ports.patrons.find(input.patronId)
  if (patron === undefined) {
    return err({ reason: PATRON_NOT_FOUND })
  }

  const book = ports.findAvailableBook(input.bookId)
  if (book === null) {
    publishHoldFailed(
      ports,
      {
        patronId: patron.patronId,
        bookId: input.bookId,
        libraryBranchId: null,
        reason: 'book is not available',
      },
      correlationId,
    )
    return err({ reason: 'book is not available' })
  }

  const till =
    holdDays === null
      ? null
      : ports.clock.now() + holdDays * DAY_IN_MILLISECONDS

  const placement = placeHoldOnPatron(patron, book, till)
  if (!placement.ok) {
    publishHoldFailed(
      ports,
      {
        patronId: patron.patronId,
        bookId: input.bookId,
        libraryBranchId: book.libraryBranchId,
        reason: placement.error.reason,
      },
      correlationId,
    )
    return err(placement.error)
  }

  ports.patrons.save(placement.value.patron, patron.version)
  publishPatronEvent(
    ports,
    'BookPlacedOnHold',
    placement.value.bookPlacedOnHold,
    patron.patronId,
    correlationId,
    null,
  )

  const maximum = placement.value.maximumNumberOfHoldsReached
  if (maximum !== null) {
    publishPatronEvent(
      ports,
      'MaximumNumberOfHoldsReached',
      maximum,
      patron.patronId,
      correlationId,
      null,
    )
  }

  return ok(placement.value.bookPlacedOnHold)
}
