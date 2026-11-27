import type { Bus, Clock, DomainEvent } from '../../commons/index.ts'
import {
  onBookCheckedOut,
  onBookHoldCanceled,
  onBookHoldExpired,
  onBookInstanceAdded,
  onBookPlacedOnHold,
  onBookReturned,
} from './application/handlers.ts'
import type { IdGenerator } from './application/ports.ts'
import type { BookCapability } from './infrastructure/books.ts'
import { createBooks } from './infrastructure/books.ts'

export * from './domain/index.ts'
export { createBooks, createBookQueries } from './infrastructure/books.ts'
export type {
  BookCapability,
  BookQueries,
  BookView,
} from './infrastructure/books.ts'
export type { IdGenerator } from './application/ports.ts'

export type BookHandlerDependencies = {
  capability: BookCapability
  bus: Bus
  clock: Clock
  ids: IdGenerator
}

export function registerBookHandlers(
  dependencies: BookHandlerDependencies,
): void {
  const { capability, bus, clock, ids } = dependencies
  const ports = {
    books: createBooks(capability),
    publish: bus.publisherFor('lending', 'book'),
    clock,
    ids,
  }

  const register = (
    handlerId: string,
    type: string,
    handler: (event: DomainEvent) => void,
  ): void => {
    bus.subscribe(
      { handlerId, module: 'lending', component: 'book', type },
      handler,
    )
  }

  register('book.on-instance-added', 'BookInstanceAddedToCatalogue', (event) =>
    onBookInstanceAdded(event, ports),
  )
  register('book.on-placed-on-hold', 'BookPlacedOnHold', (event) =>
    onBookPlacedOnHold(event, ports),
  )
  register('book.on-hold-canceled', 'BookHoldCanceled', (event) =>
    onBookHoldCanceled(event, ports),
  )
  register('book.on-checked-out', 'BookCheckedOut', (event) =>
    onBookCheckedOut(event, ports),
  )
  register('book.on-returned', 'BookReturned', (event) =>
    onBookReturned(event, ports),
  )
  register('book.on-hold-expired', 'BookHoldExpired', (event) =>
    onBookHoldExpired(event, ports),
  )
}
