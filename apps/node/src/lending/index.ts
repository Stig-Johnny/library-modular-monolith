import { openLendingDatabase, type LendingDatabase } from './database.ts'
import {
  createBookQueries,
  registerBookHandlers,
  type BookHandlerDependencies,
  type BookQueries,
} from './book/index.ts'
import {
  createDailysheetQueries,
  registerDailysheetHandlers,
  type DailysheetQueries,
} from './dailysheet/index.ts'
import {
  createPatronApplication,
  createPatronQueries,
  type CreatePatronInput,
  type PatronApplication,
  type PatronCreated,
  type PatronQueries,
  type PlaceOnHoldInput,
} from './patron/index.ts'
import { manifest } from './module.ts'

type Lending = BookQueries &
  DailysheetQueries &
  PatronQueries & {
    createPatron(input: CreatePatronInput): PatronCreated
    placeOnHold(
      input: PlaceOnHoldInput,
    ): ReturnType<PatronApplication['placeOnHold']>
  }

type LendingDependencies = Omit<
  BookHandlerDependencies,
  'capability'
> & { lending: LendingDatabase }

export function openLending(path: string): LendingDatabase {
  return openLendingDatabase(path, manifest)
}

export function createLending(dependencies: LendingDependencies): Lending {
  const { lending, bus, clock, ids } = dependencies
  const queries = createBookQueries(lending.book)
  const sheet = createDailysheetQueries(lending.dailysheet)
  const patronQueries = createPatronQueries(lending.patron)
  const patron = createPatronApplication({
    capability: lending.patron,
    bus,
    clock,
    ids,
    findAvailableBook: queries.findAvailableBook,
  })
  registerBookHandlers({ capability: lending.book, bus, clock, ids })
  registerDailysheetHandlers({ capability: lending.dailysheet, bus })
  patron.registerHandlers()

  const { transaction } = lending.ports
  return {
    ...queries,
    ...sheet,
    ...patronQueries,
    createPatron(input) {
      return transaction(() => patron.createPatron(input))
    },
    placeOnHold(input) {
      return transaction(() => patron.placeOnHold(input))
    },
  }
}
