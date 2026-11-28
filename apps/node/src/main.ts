import {
  createBus,
  createDispatcher,
  type Clock,
  type Dispatcher,
  type IdGenerator,
  type OutboxStore,
} from './commons/index.ts'
import {
  createCatalogue,
  openCatalogue,
  type Catalogue,
} from './catalogue/index.ts'
import { createLending, openLending } from './lending/index.ts'

const MAXIMUM_DELIVERY_ATTEMPTS = 5
const MAXIMUM_DRAIN_PASSES = 100

export type Library = {
  catalogue: Catalogue
  lending: ReturnType<typeof createLending>
  drain(): void
  close(): void
}

type LibraryDependencies = {
  catalogueDatabase: string
  lendingDatabase: string
  clock: Clock
  ids: IdGenerator
}

export function drainUntilSettled(
  dispatcher: Dispatcher,
  outboxes: readonly OutboxStore[],
  maximumPasses: number,
): void {
  // A delivery loop that never settles is a bug to report, not to wait out.
  let passes = 0
  while (dispatcher.dispatchOnce() > 0) {
    passes += 1
    if (passes >= maximumPasses) {
      throw new Error(`drain did not settle after ${maximumPasses} passes`)
    }
  }
  // due() skips every row of an aggregate once one of its rows is dead-lettered, so a
  // dead-lettered row is held, not reported here, until P3's dead-letter metrics.
  const undelivered = outboxes.flatMap((outbox) =>
    outbox.due(Number.MAX_SAFE_INTEGER),
  )
  if (undelivered.length > 0) {
    const events = undelivered
      .map((row) => `${row.event.type} ${row.event.eventId}`)
      .join(', ')
    throw new Error(`drain left undelivered events: ${events}`)
  }
}

export function createLibrary(dependencies: LibraryDependencies): Library {
  const { catalogueDatabase, lendingDatabase, clock, ids } = dependencies
  const catalogueModule = openCatalogue(catalogueDatabase)
  const lendingModule = openLending(lendingDatabase)
  const bus = createBus({
    modules: {
      catalogue: catalogueModule.ports,
      lending: lendingModule.ports,
    },
  })
  const catalogue = createCatalogue({
    catalogue: catalogueModule,
    bus,
    clock,
    ids,
  })
  const lending = createLending({ lending: lendingModule, bus, clock, ids })

  bus.seal()
  const dispatcher = createDispatcher({
    bus,
    clock,
    maxAttempts: MAXIMUM_DELIVERY_ATTEMPTS,
  })

  return {
    catalogue,
    lending,
    drain() {
      drainUntilSettled(
        dispatcher,
        [catalogueModule.ports.outbox, lendingModule.ports.outbox],
        MAXIMUM_DRAIN_PASSES,
      )
    },
    close() {
      lendingModule.close()
      catalogueModule.close()
    },
  }
}
