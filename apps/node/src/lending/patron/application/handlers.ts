import type { DomainEvent } from '../../../commons/index.ts'
import { cancelHold } from '../domain/index.ts'
import { parseBookDuplicateHoldFound } from './events.ts'
import type { ApplicationPorts } from './ports.ts'
import { publishPatronEvent } from './publish.ts'

export function onBookDuplicateHoldFound(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  const { bookId, secondPatronId } = parseBookDuplicateHoldFound(event)
  // G5: the policy issues CancelDuplicateHold to patron itself (duplicate-hold.md), even when it
  // then finds nothing to cancel; the dispatcher logged the delivery before this handler ran.
  ports.recorder.record({
    sender: 'patron',
    receiver: 'patron',
    kind: 'call',
    name: 'CancelDuplicateHold',
    publication: null,
  })
  const patron = ports.patrons.find(secondPatronId)
  if (patron === undefined) return

  const cancelled = cancelHold(patron, bookId)
  if (cancelled === null) return
  ports.patrons.save(cancelled.patron, patron.version)

  publishPatronEvent(
    ports,
    'BookHoldCanceled',
    {
      patronId: patron.patronId,
      bookId,
      libraryBranchId: cancelled.hold.libraryBranchId,
      reason: 'duplicate',
    },
    patron.patronId,
    event.correlationId,
    event.eventId,
  )
}
