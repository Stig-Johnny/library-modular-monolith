import { bookIdOf, bookTypeOf, type BookId, type BookType } from '../../../catalogue/index.ts'
import {
  AggregateRootIsStale,
  libraryBranchIdOf,
  readInteger,
  readNullableInteger,
  readText,
  type LibraryBranchId,
  type OwnerSql,
  type Row,
} from '../../../commons/index.ts'
import type { Book } from '../domain/index.ts'
import type { Books } from '../application/ports.ts'

export type BookView = {
  bookId: BookId
  bookType: BookType
  libraryBranchId: LibraryBranchId
}

export type BookQueries = {
  findAvailableBook(bookId: BookId): BookView | null
  findBookOnHold(bookId: BookId, patronId: string): BookView | null
  findCheckedOutBook(bookId: BookId, patronId: string): BookView | null
}

function bookFromRow(row: Row): Book {
  const bookType = bookTypeOf(readText(row, 'book_type'))
  if (!bookType.ok) throw bookType.error
  const bookId = bookIdOf(readText(row, 'book_id'))
  if (!bookId.ok) throw bookId.error
  const libraryBranchId = libraryBranchIdOf(readText(row, 'library_branch_id'))
  if (!libraryBranchId.ok) throw libraryBranchId.error
  const base = {
    bookId: bookId.value,
    bookType: bookType.value,
    libraryBranchId: libraryBranchId.value,
    version: readInteger(row, 'version'),
  }
  const state = readText(row, 'state')
  if (state === 'OnHold') {
    return {
      ...base,
      state: 'OnHold',
      byPatron: readText(row, 'by_patron'),
      till: readNullableInteger(row, 'till'),
    }
  }
  if (state === 'CheckedOut') {
    return {
      ...base,
      state: 'CheckedOut',
      byPatron: readText(row, 'by_patron'),
    }
  }
  if (state !== 'Available') throw new Error(`unknown book state: ${state}`)
  return { ...base, state: 'Available' }
}

function byPatronOf(book: Book): string | null {
  return book.state === 'Available' ? null : book.byPatron
}

function tillOf(book: Book): number | null {
  return book.state === 'OnHold' ? book.till : null
}

function viewOf(book: Book): BookView {
  return {
    bookId: book.bookId,
    bookType: book.bookType,
    libraryBranchId: book.libraryBranchId,
  }
}

export function createBooks(db: OwnerSql): Books {
  return {
    find(bookId: BookId): Book | undefined {
      const row = db.sql`
        SELECT book_id, book_type, library_branch_id, state, by_patron, till, version
        FROM books
        WHERE book_id = ${bookId}
      `.rows[0]
      return row === undefined ? undefined : bookFromRow(row)
    },

    insert(book: Book): void {
      db.sql`
        INSERT INTO books (book_id, book_type, library_branch_id, state, by_patron, till, version)
        VALUES (${book.bookId}, ${book.bookType}, ${book.libraryBranchId}, ${book.state}, ${byPatronOf(book)}, ${tillOf(book)}, ${book.version})
      `
    },

    // S20/F10: the old version is the write guard; no matching row means another writer won.
    save(book: Book, expectedVersion: number): void {
      const result = db.sql`
        UPDATE books
        SET state = ${book.state}, by_patron = ${byPatronOf(book)}, till = ${tillOf(book)}, version = ${book.version}
        WHERE book_id = ${book.bookId} AND version = ${expectedVersion}
      `
      if (result.changes === 0) {
        throw new AggregateRootIsStale('Book', book.bookId)
      }
    },
  }
}

export function createBookQueries(db: OwnerSql): BookQueries {
  const books = createBooks(db)
  return {
    findAvailableBook(bookId) {
      const book = books.find(bookId)
      return book !== undefined && book.state === 'Available' ? viewOf(book) : null
    },

    findBookOnHold(bookId, patronId) {
      const book = books.find(bookId)
      return book !== undefined && book.state === 'OnHold' && book.byPatron === patronId
        ? viewOf(book)
        : null
    },

    findCheckedOutBook(bookId, patronId) {
      const book = books.find(bookId)
      return book !== undefined && book.state === 'CheckedOut' && book.byPatron === patronId
        ? viewOf(book)
        : null
    },
  }
}
