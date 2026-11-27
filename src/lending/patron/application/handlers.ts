import { newEvent, type DomainEvent } from '../../../commons/index.ts'
import { cancelHold } from '../domain/index.ts'
import { parseBookDuplicateHoldFound } from './events.ts'
import type { ApplicationPorts } from './ports.ts'

export function onBookDuplicateHoldFound(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  const { bookId, secondPatronId } = parseBookDuplicateHoldFound(event)
  const patron = ports.patrons.find(secondPatronId)
  if (patron === undefined) return

  const cancelled = cancelHold(patron, bookId)
  if (cancelled === null) return
  ports.patrons.save(cancelled.patron, patron.version)

  ports.publish(
    newEvent({
      type: 'BookHoldCanceled',
      aggregateId: patron.patronId,
      payload: {
        patronId: patron.patronId,
        bookId,
        libraryBranchId: cancelled.hold.libraryBranchId,
        reason: 'duplicate',
      },
      eventId: ports.ids.next(),
      occurredAt: ports.clock.now(),
      correlationId: event.correlationId,
      causationId: event.eventId,
    }),
  )
}
