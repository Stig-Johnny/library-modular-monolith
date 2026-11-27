import { valueOrThrow } from '../../../commons/index.ts'
import {
  newPatron,
  patronIdOf,
  type PatronCreated,
  type PatronType,
} from '../domain/index.ts'
import type { ApplicationPorts } from './ports.ts'
import { publishPatronEvent } from './publish.ts'

export type CreatePatronInput = {
  patronType: PatronType
}

export function createPatron(
  input: CreatePatronInput,
  ports: ApplicationPorts,
): PatronCreated {
  const correlationId = ports.ids.next()
  const patronId = valueOrThrow(patronIdOf(ports.ids.next()))
  const patron = newPatron(patronId, input.patronType)
  ports.patrons.insert(patron)

  publishPatronEvent(
    ports,
    'PatronCreated',
    {
      patronId: patron.patronId,
      patronType: patron.patronType,
    },
    patron.patronId,
    correlationId,
    null,
  )

  return { patronId: patron.patronId, patronType: patron.patronType }
}
