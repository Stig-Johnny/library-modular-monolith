import { readText, valueOrThrow, type OwnerSql } from '../../commons/index.ts'
import {
  authorOf,
  bookIdOf,
  bookTitleOf,
  isbnOf,
  type Book,
  type BookInstance,
} from '../domain/index.ts'
import type { Books } from '../application/ports.ts'

export function createBooks(db: OwnerSql): Books {
  return {
    findByIsbn(isbn) {
      const rows = db.sql`
        SELECT id, isbn, title, author
        FROM catalogue_book
        WHERE isbn = ${isbn}
      `.rows
      const row = rows[0]
      if (row === undefined) return undefined
      const book: Book = {
        id: valueOrThrow(bookIdOf(readText(row, 'id'))),
        isbn: valueOrThrow(isbnOf(readText(row, 'isbn'))),
        title: valueOrThrow(bookTitleOf(readText(row, 'title'))),
        author: valueOrThrow(authorOf(readText(row, 'author'))),
      }
      return book
    },

    addBook(book) {
      db.sql`
        INSERT INTO catalogue_book (id, isbn, title, author)
        VALUES (${book.id}, ${book.isbn}, ${book.title}, ${book.author})
      `
    },

    addInstance(instance: BookInstance) {
      db.sql`
        INSERT INTO catalogue_book_instance (id, isbn, book_type, library_branch_id)
        VALUES (${instance.id}, ${instance.isbn}, ${instance.bookType}, ${instance.libraryBranchId})
      `
    },
  }
}
