import { readText, type OwnerSql } from '../../commons/index.ts'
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
      const id = bookIdOf(readText(row, 'id'))
      if (!id.ok) throw id.error
      const storedIsbn = isbnOf(readText(row, 'isbn'))
      if (!storedIsbn.ok) throw storedIsbn.error
      const title = bookTitleOf(readText(row, 'title'))
      if (!title.ok) throw title.error
      const author = authorOf(readText(row, 'author'))
      if (!author.ok) throw author.error
      const book: Book = {
        id: id.value,
        isbn: storedIsbn.value,
        title: title.value,
        author: author.value,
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
