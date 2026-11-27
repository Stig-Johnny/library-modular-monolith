import { bookTypeOf } from '../../../catalogue/index.ts'
import { newEvent, type DomainEvent } from '../../../commons/index.ts'
import {
  cancelHold,
  checkOut,
  expireHold,
  isOnHoldByAnotherPatron,
  newAvailableBook,
  placeOnHold,
  returnBook,
  type Book,
} from '../domain/index.ts'
import type { ApplicationPorts } from './ports.ts'

function textOf(event: DomainEvent, key: string): string | undefined {
  const value = event.payload[key]
  return typeof value === 'string' ? value : undefined
}

function tillOf(event: DomainEvent): number | null {
  const value = event.payload['till']
  if (typeof value === 'number') return value
  if (typeof value === 'bigint') return Number(value)
  return null
}

function saveIfChanged(ports: ApplicationPorts, before: Book, after: Book): void {
  if (after !== before) ports.books.save(after, before.version)
}

export function onBookInstanceAdded(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  const bookId = textOf(event, 'bookId')
  const bookTypeText = textOf(event, 'bookType')
  const libraryBranchId = textOf(event, 'libraryBranchId')
  if (bookId === undefined || bookTypeText === undefined || libraryBranchId === undefined) {
    return
  }
  const bookType = bookTypeOf(bookTypeText)
  if (!bookType.ok) throw bookType.error
  ports.books.insert(
    newAvailableBook({
      bookId,
      bookType: bookType.value,
      libraryBranchId,
    }),
  )
}

export function onBookPlacedOnHold(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  const bookId = textOf(event, 'bookId')
  const patronId = textOf(event, 'patronId')
  if (bookId === undefined || patronId === undefined) return
  const book = ports.books.find(bookId)
  if (book === undefined) return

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
    return
  }

  saveIfChanged(ports, book, placeOnHold(book, patronId, tillOf(event)))
}

export function onBookHoldCanceled(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  const bookId = textOf(event, 'bookId')
  const patronId = textOf(event, 'patronId')
  if (bookId === undefined || patronId === undefined) return
  const book = ports.books.find(bookId)
  if (book === undefined) return
  saveIfChanged(ports, book, cancelHold(book, patronId))
}

export function onBookHoldExpired(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  const bookId = textOf(event, 'bookId')
  const patronId = textOf(event, 'patronId')
  if (bookId === undefined || patronId === undefined) return
  const book = ports.books.find(bookId)
  if (book === undefined) return
  saveIfChanged(ports, book, expireHold(book, patronId))
}

export function onBookCheckedOut(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  const bookId = textOf(event, 'bookId')
  const patronId = textOf(event, 'patronId')
  if (bookId === undefined || patronId === undefined) return
  const book = ports.books.find(bookId)
  if (book === undefined) return
  saveIfChanged(ports, book, checkOut(book, patronId))
}

export function onBookReturned(
  event: DomainEvent,
  ports: ApplicationPorts,
): void {
  const bookId = textOf(event, 'bookId')
  if (bookId === undefined) return
  const book = ports.books.find(bookId)
  if (book === undefined) return
  saveIfChanged(ports, book, returnBook(book))
}
