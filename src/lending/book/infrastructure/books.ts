import type { BookId, BookType } from '../../../catalogue/index.ts'
import {
  AggregateRootIsStale,
  type Row,
  type SqlResult,
  type SqlValue,
} from '../../../commons/index.ts'
import type { Book } from '../domain/index.ts'
import type { Books } from '../application/ports.ts'

export type BookCapability = {
  sql(strings: TemplateStringsArray, ...values: SqlValue[]): SqlResult
}

export type BookView = {
  bookId: BookId
  bookType: BookType
  libraryBranchId: string
}

export type BookQueries = {
  findAvailableBook(bookId: string): BookView | null
  findBookOnHold(bookId: string, patronId: string): BookView | null
  findCheckedOutBook(bookId: string, patronId: string): BookView | null
}

function text(value: SqlValue | undefined): string {
  if (typeof value === 'string') return value
  if (value === null || value === undefined) return ''
  return String(value)
}

function number(value: SqlValue | undefined): number {
  if (typeof value === 'number') return value
  if (typeof value === 'bigint') return Number(value)
  throw new Error('column is not numeric')
}

function bookFromRow(row: Row): Book {
  const base = {
    bookId: text(row['book_id']),
    bookType: text(row['book_type']) as BookType,
    libraryBranchId: text(row['library_branch_id']),
    version: number(row['version']),
  }
  const state = text(row['state'])
  if (state === 'OnHold') {
    return {
      ...base,
      state: 'OnHold',
      byPatron: text(row['by_patron']),
      till: row['till'] === null ? null : number(row['till']),
    }
  }
  if (state === 'CheckedOut') {
    return {
      ...base,
      state: 'CheckedOut',
      byPatron: text(row['by_patron']),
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

export function createBooks(db: BookCapability): Books {
  return {
    find(bookId: string): Book | undefined {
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

export function createBookQueries(db: BookCapability): BookQueries {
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
