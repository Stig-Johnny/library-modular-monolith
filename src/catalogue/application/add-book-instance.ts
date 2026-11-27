import {
  err,
  libraryBranchIdOf,
  newEvent,
  ok,
  type Result,
  type ValidationError,
} from '../../commons/index.ts'
import { bookIdOf, bookTypeOf, isbnOf, type BookInstance } from '../domain/index.ts'
import type {
  AddBookInstanceInput,
  AddBookInstanceRejection,
  ApplicationPorts,
} from './ports.ts'

export function addBookInstance(
  input: AddBookInstanceInput,
  ports: ApplicationPorts,
): Result<BookInstance, AddBookInstanceRejection> {
  const isbn = isbnOf(input.isbn)
  if (!isbn.ok) return err<ValidationError>(isbn.error)

  const bookType = bookTypeOf(input.bookType)
  if (!bookType.ok) return err<ValidationError>(bookType.error)

  const libraryBranchId = libraryBranchIdOf(input.libraryBranchId)
  if (!libraryBranchId.ok) return err<ValidationError>(libraryBranchId.error)

  const book = ports.books.findByIsbn(isbn.value)
  if (book === undefined) {
    return err({ kind: 'unknown-isbn', isbn: isbn.value })
  }

  const id = bookIdOf(ports.ids.next())
  if (!id.ok) return err<ValidationError>(id.error)

  const instance: BookInstance = {
    id: id.value,
    isbn: book.isbn,
    bookType: bookType.value,
    libraryBranchId: libraryBranchId.value,
  }
  ports.books.addInstance(instance)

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
