import { newEvent, valueOrThrow } from '../../../commons/index.ts'
import {
  newPatron,
  patronIdOf,
  type PatronCreated,
  type PatronType,
} from '../domain/index.ts'
import type { ApplicationPorts } from './ports.ts'

export type CreatePatronInput = {
  patronType: PatronType
}

export function createPatron(
  input: CreatePatronInput,
  ports: ApplicationPorts,
): PatronCreated {
  const patronId = valueOrThrow(patronIdOf(ports.ids.next()))
  const patron = newPatron(patronId, input.patronType)
  ports.patrons.insert(patron)

  const eventId = ports.ids.next()
  ports.publish(
    newEvent({
      type: 'PatronCreated',
      aggregateId: patron.patronId,
      payload: {
        patronId: patron.patronId,
        patronType: patron.patronType,
      },
      eventId,
      occurredAt: ports.clock.now(),
      correlationId: eventId,
      causationId: null,
    }),
  )

  return { patronId: patron.patronId, patronType: patron.patronType }
}
