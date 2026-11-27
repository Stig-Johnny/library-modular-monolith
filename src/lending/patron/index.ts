import type {
  Bus,
  Clock,
  IdGenerator,
  OwnerSql,
  Result,
} from '../../commons/index.ts'
import { createPatron as createPatronUseCase } from './application/create-patron.ts'
import {
  placeOnHold as placeOnHoldUseCase,
  type PlaceOnHoldInput,
  type PlaceOnHoldRejection,
} from './application/place-on-hold.ts'
import { onBookDuplicateHoldFound } from './application/handlers.ts'
import type {
  ApplicationPorts,
  FindAvailableBook,
  FindBookOnHold,
  FindCheckedOutBook,
} from './application/ports.ts'
import { createPatrons } from './infrastructure/patrons.ts'
import type { Patron, PatronCreated, PatronType } from './domain/index.ts'

export { patronIdOf } from './domain/index.ts'
export type {
  Patron,
  PatronCreated,
  PatronId,
  PatronType,
} from './domain/index.ts'
export type {
  AvailableBook,
  FindAvailableBook,
  FindBookOnHold,
  FindCheckedOutBook,
  Patrons,
} from './application/ports.ts'
export type { CreatePatronInput } from './application/create-patron.ts'
export type {
  PlaceOnHoldInput,
  PlaceOnHoldRejection,
} from './application/place-on-hold.ts'

export type PatronDependencies = {
  capability: OwnerSql
  bus: Bus
  clock: Clock
  ids: IdGenerator
  findAvailableBook: FindAvailableBook
  findBookOnHold: FindBookOnHold
  findCheckedOutBook: FindCheckedOutBook
}

export type PatronApplication = {
  createPatron(input: { patronType: PatronType }): PatronCreated
  placeOnHold(
    input: PlaceOnHoldInput,
  ): Result<Patron, PlaceOnHoldRejection>
  registerHandlers(): void
}

export function createPatronApplication(
  dependencies: PatronDependencies,
): PatronApplication {
  const { capability, bus, clock, ids } = dependencies
  const ports: ApplicationPorts = {
    patrons: createPatrons(capability),
    findAvailableBook: dependencies.findAvailableBook,
    findBookOnHold: dependencies.findBookOnHold,
    findCheckedOutBook: dependencies.findCheckedOutBook,
    publish: bus.publisherFor('lending', 'patron'),
    clock,
    ids,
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
