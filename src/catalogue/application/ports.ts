import type {
  Clock,
  IdGenerator,
  Publisher,
  ValidationError,
} from '../../commons/index.ts'
import type { Book, BookInstance, Isbn } from '../domain/index.ts'

export type Books = {
  findByIsbn(isbn: Isbn): Book | undefined
  addBook(book: Book): void
  addInstance(instance: BookInstance): void
}

export type ApplicationPorts = {
  books: Books
  publish: Publisher
  clock: Clock
  ids: IdGenerator
}

export type AddBookInput = {
  isbn: string
  title: string
  author: string
}

export type AddBookInstanceInput = {
  isbn: string
  bookType: string
  libraryBranchId: string
}

export type UnknownIsbn = {
  readonly kind: 'unknown-isbn'
  readonly isbn: string
}

export type AddBookInstanceRejection = UnknownIsbn | ValidationError
