import { manifest } from './module.ts'
import { openCatalogueDatabase, type CatalogueDatabase } from './database.ts'
import { createBooks } from './infrastructure/books.ts'
import { addBook } from './application/add-book.ts'
import { addBookInstance } from './application/add-book-instance.ts'
import type {
  AddBookInput,
  AddBookInstanceInput,
  AddBookInstanceRejection,
  ApplicationPorts,
} from './application/ports.ts'
import type { Book, BookInstance } from './domain/index.ts'
import {
  noFlowRecorder,
  type Bus,
  type Clock,
  type FlowRecorder,
  type IdGenerator,
  type Result,
  type ValidationError,
} from '../commons/index.ts'

export type { BookId, BookType } from './domain/index.ts'
export { bookIdOf, bookTypeOf } from './domain/index.ts'

export type Catalogue = {
  addBook(input: AddBookInput): Result<Book, ValidationError>
  addBookInstance(
    input: AddBookInstanceInput,
  ): Result<BookInstance, AddBookInstanceRejection>
}

type CatalogueDependencies = {
  catalogue: CatalogueDatabase
  bus: Bus
  clock: Clock
  ids: IdGenerator
  recorder?: FlowRecorder
}

export function openCatalogue(path: string): CatalogueDatabase {
  return openCatalogueDatabase(path, manifest)
}

export function createCatalogue(
  dependencies: CatalogueDependencies,
): Catalogue {
  const { catalogue, bus, clock, ids, recorder = noFlowRecorder } = dependencies
  const ports: ApplicationPorts = {
    books: createBooks(catalogue.capability),
    publish: bus.publisherFor('catalogue', 'catalogue'),
    clock,
    ids,
  }

  // G5: a command from outside is recorded as it arrives at the face, before its transaction, so
  // a rejected command is still in the flow's log.
  return {
    addBook(input) {
      recorder.record({
        sender: 'actor',
        receiver: 'catalogue',
        kind: 'call',
        name: 'AddBook',
        publication: null,
      })
      return catalogue.ports.transaction(() => addBook(input, ports))
    },
    addBookInstance(input) {
      recorder.record({
        sender: 'actor',
        receiver: 'catalogue',
        kind: 'call',
        name: 'AddBookInstance',
        publication: null,
      })
      return catalogue.ports.transaction(() =>
        addBookInstance(input, ports),
      )
    },
  }
}
