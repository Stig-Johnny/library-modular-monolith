import { bookTitleOf, authorOf, isbnOf, type Book } from '../domain/index.ts'
import type { ApplicationPorts, AddBookInput } from './ports.ts'
import { err, type Result, type ValidationError } from '../../commons/index.ts'
import { firstBookProblem, newCatalogueEntry } from './new-entry.ts'

export function addBook(
  input: AddBookInput,
  ports: ApplicationPorts,
): Result<Book, ValidationError> {
  const isbn = isbnOf(input.isbn)
  if (!isbn.ok) return err(isbn.error)

  const title = bookTitleOf(input.title)
  const author = authorOf(input.author)
  const problem = firstBookProblem([title, author])
  if (problem !== null) return err(problem)

  return newCatalogueEntry(
    ports.ids,
    (id): Book => ({
      id,
      isbn: isbn.value,
      title: title.value,
      author: author.value,
    }),
    (book) => ports.books.addBook(book),
  )
}
