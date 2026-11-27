import { newEvent } from '../../commons/index.ts'
import { bookTypeOf, err, isbnOf, ok, type BookInstance } from '../domain/index.ts'
import type { AddBookInstanceInput, ApplicationPorts } from './ports.ts'
import type {
  AddBookInstanceRejection,
} from './ports.ts'
import type { Result, ValidationError } from '../domain/index.ts'

export function addBookInstance(
  input: AddBookInstanceInput,
  ports: ApplicationPorts,
): Result<BookInstance, AddBookInstanceRejection> {
  const isbn = isbnOf(input.isbn)
  if (!isbn.ok) return err<ValidationError>(isbn.error)

  const bookType = bookTypeOf(input.bookType)
  if (!bookType.ok) return err<ValidationError>(bookType.error)

  const book = ports.books.findByIsbn(isbn.value)
  if (book === undefined) {
    return err({ kind: 'unknown-isbn', isbn: isbn.value })
  }

  const instance: BookInstance = {
    id: ports.ids.next(),
    isbn: book.isbn,
    bookType: bookType.value,
    libraryBranchId: input.libraryBranchId,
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
