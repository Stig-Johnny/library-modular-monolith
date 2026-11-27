import { bookIdOf, bookTitleOf, authorOf, isbnOf, type Book } from '../domain/index.ts'
import type { ApplicationPorts, AddBookInput } from './ports.ts'
import { err, ok, type Result, type ValidationError } from '../../commons/index.ts'

export function addBook(
  input: AddBookInput,
  ports: ApplicationPorts,
): Result<Book, ValidationError> {
  const isbn = isbnOf(input.isbn)
  if (!isbn.ok) return err(isbn.error)

  const title = bookTitleOf(input.title)
  if (!title.ok) return err(title.error)

  const author = authorOf(input.author)
  if (!author.ok) return err(author.error)

  const id = bookIdOf(ports.ids.next())
  if (!id.ok) return err(id.error)

  const book: Book = {
    id: id.value,
    isbn: isbn.value,
    title: title.value,
    author: author.value,
  }
  ports.books.addBook(book)
  return ok(book)
}
