import type { BookId } from '../../../catalogue/index.ts'
import { newEvent, type DomainEvent } from '../../../commons/index.ts'
import type { PatronId } from '../../patron/index.ts'
import {
  checkOut,
  isOnHoldByAnotherPatron,
  newAvailableBook,
  placeOnHold,
  releaseHold,
  returnBook,
  type Book,
} from '../domain/index.ts'
import {
  parseBookAndPatron,
  parseBookInstanceAdded,
  parseBookPlacedOnHold,
  parseBookReturned,
} from './events.ts'
import type { ApplicationPorts } from './ports.ts'

function applyToBook(
  ports: ApplicationPorts,
  bookId: BookId,
  change: (book: Book) => Book,
): void {
  const book = ports.books.find(bookId)
  if (book === undefined) return
  const changed = change(book)
  if (changed !== book) ports.books.save(changed, book.version)
}

export function onBookInstanceAdded(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  ports.books.insert(newAvailableBook(parseBookInstanceAdded(event)))
}

export function onBookPlacedOnHold(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  const { bookId, patronId, till } = parseBookPlacedOnHold(event)
  applyToBook(ports, bookId, (book) => {
    // S18: a hold by another patron identifies the first holder; the book itself stays with them.
    if (isOnHoldByAnotherPatron(book, patronId)) {
      ports.publish(
        newEvent({
          type: 'BookDuplicateHoldFound',
          aggregateId: book.bookId,
          payload: {
            bookId: book.bookId,
            firstPatronId: book.byPatron,
            secondPatronId: patronId,
            libraryBranchId: book.libraryBranchId,
          },
          eventId: ports.ids.next(),
          occurredAt: ports.clock.now(),
          correlationId: event.correlationId,
          causationId: event.eventId,
        }),
      )
      return book
    }
    return placeOnHold(book, patronId, till)
  })
}

function applyHoldChange(
  event: DomainEvent,
  ports: ApplicationPorts,
  change: (book: Book, patronId: PatronId) => Book,
): void {
  const { bookId, patronId } = parseBookAndPatron(event)
  applyToBook(ports, bookId, (book) => change(book, patronId))
}

function releaseBookOnHold(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  applyHoldChange(event, ports, releaseHold)
}

export function onBookHoldCanceled(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  releaseBookOnHold(event, ports)
}

export function onBookHoldExpired(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  releaseBookOnHold(event, ports)
}

export function onBookCheckedOut(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  applyHoldChange(event, ports, checkOut)
}

export function onBookReturned(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  const { bookId } = parseBookReturned(event)
  applyToBook(ports, bookId, returnBook)
}
