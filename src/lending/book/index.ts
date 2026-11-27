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
import type { ApplicationPorts } from './application/ports.ts'
import { createBooks } from './infrastructure/books.ts'

export { createBookQueries } from './infrastructure/books.ts'
export type { BookQueries } from './infrastructure/books.ts'

export type BookHandlerDependencies = {
  capability: OwnerSql
  bus: Bus
  clock: Clock
  ids: IdGenerator
}

type Handler = (event: DomainEvent, ports: ApplicationPorts) => void
type HandlerEntry = readonly [string, string, Handler]

const HANDLERS: readonly HandlerEntry[] = [
  ['book.on-instance-added', 'BookInstanceAddedToCatalogue', onBookInstanceAdded],
  ['book.on-placed-on-hold', 'BookPlacedOnHold', onBookPlacedOnHold],
  ['book.on-hold-canceled', 'BookHoldCanceled', onBookHoldCanceled],
  ['book.on-checked-out', 'BookCheckedOut', onBookCheckedOut],
  ['book.on-returned', 'BookReturned', onBookReturned],
  ['book.on-hold-expired', 'BookHoldExpired', onBookHoldExpired],
]

export function registerBookHandlers(
  dependencies: BookHandlerDependencies,
): void {
  const { capability, bus, clock, ids } = dependencies
  const ports: ApplicationPorts = {
    books: createBooks(capability),
    publish: bus.publisherFor('lending', 'book'),
    clock,
    ids,
  }

  for (const [handlerId, type, handler] of HANDLERS) {
    bus.subscribe(
      { handlerId, module: 'lending', component: 'book', type },
      (event) => handler(event, ports),
    )
  }
}
