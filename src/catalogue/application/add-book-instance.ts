import {
  err,
  libraryBranchIdOf,
  newEvent,
  ok,
  type Result,
} from '../../commons/index.ts'
import { bookTypeOf, isbnOf, type BookInstance } from '../domain/index.ts'
import type {
  AddBookInstanceInput,
  AddBookInstanceRejection,
  ApplicationPorts,
} from './ports.ts'
import { newCatalogueEntry } from './new-entry.ts'

export function addBookInstance(
  input: AddBookInstanceInput,
  ports: ApplicationPorts,
): Result<BookInstance, AddBookInstanceRejection> {
  const isbn = isbnOf(input.isbn)
  if (!isbn.ok) return err(isbn.error)

  const bookType = bookTypeOf(input.bookType)
  if (!bookType.ok) return err(bookType.error)

  const libraryBranchId = libraryBranchIdOf(input.libraryBranchId)
  if (!libraryBranchId.ok) return err(libraryBranchId.error)

  const book = ports.books.findByIsbn(isbn.value)
  if (book === undefined) {
    return err({ kind: 'unknown-isbn', isbn: isbn.value })
  }

  const added = newCatalogueEntry(
    ports.ids,
    (id): BookInstance => ({
      id,
      isbn: book.isbn,
      bookType: bookType.value,
      libraryBranchId: libraryBranchId.value,
    }),
    (instance) => ports.books.addInstance(instance),
  )
  if (!added.ok) return err(added.error)

  const instance = added.value
  const eventId = ports.ids.next()
  ports.publish(
    newEvent({
      type: 'BookInstanceAddedToCatalogue',
      aggregateId: instance.id,
      payload: {
        bookId: instance.id,
        isbn: instance.isbn,
        bookType: instance.bookType,
        libraryBranchId: instance.libraryBranchId,
      },
      eventId,
      occurredAt: ports.clock.now(),
      correlationId: eventId,
      causationId: null,
    }),
  )

  return ok(instance)
}
