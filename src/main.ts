import {
  createBus,
  createDispatcher,
  type Clock,
  type IdGenerator,
} from './commons/index.ts'
import { createCatalogue, openCatalogue } from './catalogue/index.ts'
import { createLending, openLending } from './lending/index.ts'

const MAXIMUM_DELIVERY_ATTEMPTS = 5
const MAXIMUM_DRAIN_PASSES = 100

export type Library = {
  catalogue: ReturnType<typeof createCatalogue>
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
      // A delivery loop that never settles is a bug to report, not to wait out.
      let passes = 0
      while (dispatcher.dispatchOnce() > 0) {
        passes += 1
        if (passes > MAXIMUM_DRAIN_PASSES) {
          throw new Error(
            `drain did not settle after ${MAXIMUM_DRAIN_PASSES} passes`,
          )
        }
      }
    },
    close() {
      lendingModule.close()
      catalogueModule.close()
    },
  }
}
