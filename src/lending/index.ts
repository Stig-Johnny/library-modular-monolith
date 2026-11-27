import { openLendingDatabase, type LendingDatabase } from './database.ts'
import {
  createBookQueries,
  registerBookHandlers,
  type BookHandlerDependencies,
  type BookQueries,
} from './book/index.ts'
import {
  createPatronApplication,
  type CreatePatronInput,
  type PatronApplication,
  type PatronCreated,
  type PlaceOnHoldInput,
} from './patron/index.ts'
import { manifest } from './module.ts'

export type Lending = BookQueries & {
  createPatron(input: CreatePatronInput): PatronCreated
  placeOnHold(
    input: PlaceOnHoldInput,
  ): ReturnType<PatronApplication['placeOnHold']>
}

export type LendingDependencies = Omit<
  BookHandlerDependencies,
  'capability'
> & { lending: LendingDatabase }

export function openLending(path: string): LendingDatabase {
  return openLendingDatabase(path, manifest)
}

export function createLending(dependencies: LendingDependencies): Lending {
  const { lending, bus, clock, ids } = dependencies
  const queries = createBookQueries(lending.book)
  const patron = createPatronApplication({
    capability: lending.patron,
    bus,
    clock,
    ids,
    findAvailableBook: queries.findAvailableBook,
    findBookOnHold: queries.findBookOnHold,
    findCheckedOutBook: queries.findCheckedOutBook,
  })
  registerBookHandlers({ capability: lending.book, bus, clock, ids })
  patron.registerHandlers()

  const { transaction } = lending.ports
  return {
    ...queries,
    createPatron(input) {
      return transaction(() => patron.createPatron(input))
    },
    placeOnHold(input) {
      return transaction(() => patron.placeOnHold(input))
    },
  }
}
