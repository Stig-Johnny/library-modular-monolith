import {
  newEvent,
  type Clock,
  type IdGenerator,
  type Publisher,
} from '../../../commons/index.ts'
import type { PatronId } from '../domain/index.ts'

type PatronEventPorts = {
  publish: Publisher
  clock: Clock
  ids: IdGenerator
}

export function publishPatronEvent(
  ports: PatronEventPorts,
  eventType: string,
  payload: Readonly<Record<string, unknown>>,
  patronId: PatronId,
  correlationId: string,
  causationId: string | null,
): void {
  ports.publish(
    newEvent({
      type: eventType,
      aggregateId: patronId,
      payload,
      eventId: ports.ids.next(),
      occurredAt: ports.clock.now(),
      correlationId,
      causationId,
    }),
  )
}
