import type { Clock, DomainEvent } from '../../../commons/index.ts'
import type { Book } from '../domain/index.ts'

export type IdGenerator = {
  next(): string
}

export type Publisher = (event: DomainEvent) => void

export type Books = {
  find(bookId: string): Book | undefined
  insert(book: Book): void
  save(book: Book, expectedVersion: number): void
}

export type ApplicationPorts = {
  books: Books
  publish: Publisher
  clock: Clock
  ids: IdGenerator
}
