import type {
  Bus,
  Clock,
  FlowRecorder,
  IdGenerator,
  OwnerSql,
  Result,
} from '../../commons/index.ts'
import {
  createPatron as createPatronUseCase,
  type CreatePatronInput,
} from './application/create-patron.ts'
import {
  placeOnHold as placeOnHoldUseCase,
  type PlaceOnHoldInput,
  type PlaceOnHoldRejection,
} from './application/place-on-hold.ts'
import { onBookDuplicateHoldFound } from './application/handlers.ts'
import type {
  ApplicationPorts,
  FindAvailableBook,
} from './application/ports.ts'
import { createPatrons } from './infrastructure/patrons.ts'
import type {
  BookPlacedOnHold,
  PatronCreated,
} from './domain/index.ts'

export { patronIdOf } from './domain/index.ts'
export { createPatronQueries } from './infrastructure/patrons.ts'
export type { PatronQueries } from './infrastructure/patrons.ts'
export {
  parseBookAndPatron,
  parseBookPatronAndBranch,
  parseBookPlacedOnHold,
} from './application/events.ts'
export type {
  PatronCreated,
  PatronId,
} from './domain/index.ts'
export type {
  FindAvailableBook,
  FindBookOnHold,
  FindCheckedOutBook,
} from './application/ports.ts'
export type { CreatePatronInput } from './application/create-patron.ts'
export { PATRON_NOT_FOUND } from './application/place-on-hold.ts'
export type {
  PlaceOnHoldInput,
  PlaceOnHoldRejection,
} from './application/place-on-hold.ts'

type PatronDependencies = {
  capability: OwnerSql
  bus: Bus
  clock: Clock
  ids: IdGenerator
  findAvailableBook: FindAvailableBook
  recorder: FlowRecorder
}

export type PatronApplication = {
  createPatron(input: CreatePatronInput): PatronCreated
  placeOnHold(
    input: PlaceOnHoldInput,
  ): Result<BookPlacedOnHold, PlaceOnHoldRejection>
  registerHandlers(): void
}

export function createPatronApplication(
  dependencies: PatronDependencies,
): PatronApplication {
  const { capability, bus, clock, ids, recorder } = dependencies
  const ports: ApplicationPorts = {
    patrons: createPatrons(capability),
    findAvailableBook: dependencies.findAvailableBook,
    publish: bus.publisherFor('lending', 'patron'),
    clock,
    ids,
    recorder,
  }

  return {
    createPatron(input) {
      return createPatronUseCase(input, ports)
    },
    placeOnHold(input) {
      return placeOnHoldUseCase(input, ports)
    },
    registerHandlers() {
      bus.subscribe(
        {
          handlerId: 'patron.on-duplicate-hold-found',
          module: 'lending',
          component: 'patron',
          type: 'BookDuplicateHoldFound',
        },
        (event) => onBookDuplicateHoldFound(event, ports),
      )
    },
  }
}
