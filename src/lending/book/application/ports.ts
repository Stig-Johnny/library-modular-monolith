import type { BookId } from '../../../catalogue/index.ts'
import type { Clock, IdGenerator, Publisher } from '../../../commons/index.ts'
import type { Book } from '../domain/index.ts'

export type Books = {
  find(bookId: BookId): Book | undefined
  insert(book: Book): void
  save(book: Book, expectedVersion: number): void
}

export type ApplicationPorts = {
  books: Books
  publish: Publisher
  clock: Clock
  ids: IdGenerator
}
