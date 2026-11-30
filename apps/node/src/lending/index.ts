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
  type FindAvailableBook,
  type PatronApplication,
  type PatronCreated,
  type PatronQueries,
  type PlaceOnHoldInput,
} from './patron/index.ts'
import { createPatronProfileRoutes, serveHttp } from './patronprofile/index.ts'
import { manifest } from './module.ts'

type Lending = BookQueries &
  DailysheetQueries &
  PatronQueries & {
    createPatron(input: CreatePatronInput): PatronCreated
    placeOnHold(
      input: PlaceOnHoldInput,
    ): ReturnType<PatronApplication['placeOnHold']>
    // Typed through patronprofile's functions: the root has no edge to commons (modules.md).
    http: ReturnType<typeof createPatronProfileRoutes>
    listen(options: Parameters<typeof serveHttp>[1]): ReturnType<typeof serveHttp>
  }

type LendingDependencies = Omit<
  BookHandlerDependencies,
  'capability'
> & {
  lending: LendingDatabase
  // Required, and typed through patron's dependencies like Bus and Clock above: the root has no
  // edge to commons (modules.md), so it can neither import the recorder type nor a default one.
  recorder: Parameters<typeof createPatronApplication>[0]['recorder']
}

export function openLending(path: string): LendingDatabase {
  return openLendingDatabase(path, manifest)
}

export function createLending(dependencies: LendingDependencies): Lending {
  const { lending, bus, clock, ids, recorder } = dependencies
  const queries = createBookQueries(lending.book)
  const sheet = createDailysheetQueries(lending.dailysheet)
  const patronQueries = createPatronQueries(lending.patron)
  // G5: patron's query is recorded here because only the root knows that book answers it.
  // The query this face returns below stays unrecorded: a test reading state is not the flow.
  const findAvailableBook: FindAvailableBook = (bookId) => {
    recorder.record({
      sender: 'patron',
      receiver: 'book',
      kind: 'call',
      name: 'FindAvailableBook',
      publication: null,
    })
    return queries.findAvailableBook(bookId)
  }
  const patron = createPatronApplication({
    capability: lending.patron,
    bus,
    clock,
    ids,
    findAvailableBook,
    recorder,
  })
  registerBookHandlers({ capability: lending.book, bus, clock, ids })
  registerDailysheetHandlers({ capability: lending.dailysheet, bus })
  patron.registerHandlers()

  const { transaction } = lending.ports
  // G5: the route records patronprofile's call to patron; the face's placeOnHold below stays the
  // direct actor command.
  const http = createPatronProfileRoutes({
    placeOnHold(input) {
      recorder.record({
        sender: 'patronprofile',
        receiver: 'patron',
        kind: 'call',
        name: 'PlaceOnHold',
        publication: null,
      })
      return transaction(() => patron.placeOnHold(input))
    },
    recorder,
  })
  // G5: a command from outside is recorded as it arrives at the face, before its transaction, so
  // a rejected command is still in the flow's log.
  return {
    ...queries,
    ...sheet,
    ...patronQueries,
    createPatron(input) {
      recorder.record({
        sender: 'actor',
        receiver: 'patron',
        kind: 'call',
        name: 'CreatePatron',
        publication: null,
      })
      return transaction(() => patron.createPatron(input))
    },
    placeOnHold(input) {
      recorder.record({
        sender: 'actor',
        receiver: 'patron',
        kind: 'call',
        name: 'PlaceOnHold',
        publication: null,
      })
      return transaction(() => patron.placeOnHold(input))
    },
    http,
    listen(options) {
      return serveHttp(http, options)
    },
  }
}
