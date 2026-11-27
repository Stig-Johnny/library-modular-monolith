import type { BookId } from '../../../catalogue/index.ts'
import { newEvent, type DomainEvent } from '../../../commons/index.ts'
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
  parseBookCheckedOut,
  parseBookHoldCanceled,
  parseBookHoldExpired,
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

export function onBookHoldCanceled(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  const { bookId, patronId } = parseBookHoldCanceled(event)
  applyToBook(ports, bookId, (book) => releaseHold(book, patronId))
}

export function onBookHoldExpired(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  const { bookId, patronId } = parseBookHoldExpired(event)
  applyToBook(ports, bookId, (book) => releaseHold(book, patronId))
}

export function onBookCheckedOut(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  const { bookId, patronId } = parseBookCheckedOut(event)
  applyToBook(ports, bookId, (book) => checkOut(book, patronId))
}

export function onBookReturned(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  const { bookId } = parseBookReturned(event)
  applyToBook(ports, bookId, returnBook)
}
