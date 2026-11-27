import type { BookId } from '../../../catalogue/index.ts'
import {
  err,
  newEvent,
  ok,
  ValidationError,
  type Result,
} from '../../../commons/index.ts'
import {
  placeOnHold as placeHoldOnPatron,
  type BookHoldFailed,
  type HoldRejection,
  type Patron,
  type PatronId,
} from '../domain/index.ts'
import type { ApplicationPorts } from './ports.ts'

export type PlaceOnHoldInput = {
  patronId: PatronId
  bookId: BookId
  holdDays: number | null
}

export type PlaceOnHoldRejection = HoldRejection | ValidationError

const DAY_IN_MILLISECONDS = 86_400_000

function publishHoldFailed(
  ports: ApplicationPorts,
  failure: BookHoldFailed,
): void {
  const eventId = ports.ids.next()
  ports.publish(
    newEvent({
      type: 'BookHoldFailed',
      aggregateId: failure.patronId,
      payload: failure,
      eventId,
      occurredAt: ports.clock.now(),
      correlationId: eventId,
      causationId: null,
    }),
  )
}

export function placeOnHold(
  input: PlaceOnHoldInput,
  ports: ApplicationPorts,
): Result<Patron, PlaceOnHoldRejection> {
  const { holdDays } = input
  if (
    holdDays !== null &&
    (!Number.isSafeInteger(holdDays) || holdDays < 1)
  ) {
    return err(
      new ValidationError(
        'holdDays',
        'holdDays must be a whole number of at least 1',
      ),
    )
  }

  const patron = ports.patrons.find(input.patronId)
  if (patron === undefined) {
    return err({ reason: 'patron not found' })
  }

  const book = ports.findAvailableBook(input.bookId)
  if (book === null) {
    publishHoldFailed(ports, {
      patronId: patron.patronId,
      bookId: input.bookId,
      libraryBranchId: null,
      reason: 'book is not available',
    })
    return err({ reason: 'book is not available' })
  }

  const till =
    holdDays === null
      ? null
      : ports.clock.now() + holdDays * DAY_IN_MILLISECONDS

  const placement = placeHoldOnPatron(patron, book, till)
  if (!placement.ok) {
    publishHoldFailed(ports, {
      patronId: patron.patronId,
      bookId: input.bookId,
      libraryBranchId: book.libraryBranchId,
      reason: placement.error.reason,
    })
    return err(placement.error)
  }

  ports.patrons.save(placement.value.patron, patron.version)
  const correlationId = ports.ids.next()
  ports.publish(
    newEvent({
      type: 'BookPlacedOnHold',
      aggregateId: patron.patronId,
      payload: placement.value.bookPlacedOnHold,
      eventId: ports.ids.next(),
      occurredAt: ports.clock.now(),
      correlationId,
      causationId: null,
    }),
  )

  const maximum = placement.value.maximumNumberOfHoldsReached
  if (maximum !== null) {
    ports.publish(
      newEvent({
        type: 'MaximumNumberOfHoldsReached',
        aggregateId: patron.patronId,
        payload: maximum,
        eventId: ports.ids.next(),
        occurredAt: ports.clock.now(),
        correlationId,
        causationId: null,
      }),
    )
  }

  return ok(placement.value.patron)
}
