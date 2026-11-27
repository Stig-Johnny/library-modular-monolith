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
import type {
  Bus,
  Clock,
  IdGenerator,
  Result,
  ValidationError,
} from '../commons/index.ts'

export type { BookId, BookType } from './domain/index.ts'
export { bookIdOf, bookTypeOf } from './domain/index.ts'
export type { BookInstanceAddedToCatalogue } from './domain/index.ts'

export type Catalogue = {
  addBook(input: AddBookInput): Result<Book, ValidationError>
  addBookInstance(
    input: AddBookInstanceInput,
  ): Result<BookInstance, AddBookInstanceRejection>
}

export type CatalogueDependencies = {
  catalogue: CatalogueDatabase
  bus: Bus
  clock: Clock
  ids: IdGenerator
}

export function openCatalogue(path: string): CatalogueDatabase {
  return openCatalogueDatabase(path, manifest)
}

export function createCatalogue(
  dependencies: CatalogueDependencies,
): Catalogue {
  const { catalogue, bus, clock, ids } = dependencies
  const ports: ApplicationPorts = {
    books: createBooks(catalogue.capability),
    publish: bus.publisherFor('catalogue', 'catalogue'),
    clock,
    ids,
  }

  return {
    addBook(input) {
      return catalogue.ports.transaction(() => addBook(input, ports))
    },
    addBookInstance(input) {
      return catalogue.ports.transaction(() =>
        addBookInstance(input, ports),
      )
    },
  }
}
