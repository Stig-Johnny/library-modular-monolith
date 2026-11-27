import type {
  Bus,
  Clock,
  DomainEvent,
  IdGenerator,
  OwnerSql,
} from '../../commons/index.ts'
import {
  onBookCheckedOut,
  onBookHoldCanceled,
  onBookHoldExpired,
  onBookInstanceAdded,
  onBookPlacedOnHold,
  onBookReturned,
} from './application/handlers.ts'
import {
  createBookQueries as queriesFor,
  createBooks,
  type BookQueries,
} from './infrastructure/books.ts'

export type {
  BookQueries,
  BookView,
} from './infrastructure/books.ts'

export type BookHandlerDependencies = {
  capability: OwnerSql
  bus: Bus
  clock: Clock
  ids: IdGenerator
}

export function createBookQueries(capability: OwnerSql): BookQueries {
  return queriesFor(capability)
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
