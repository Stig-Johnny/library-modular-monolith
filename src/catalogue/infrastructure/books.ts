import type { Book, BookInstance } from '../domain/index.ts'
import type { Books } from '../application/ports.ts'
import type { CatalogueCapability } from '../database.ts'

function text(value: string | number | bigint | null): string {
  return value === null ? '' : String(value)
}

export function createBooks(db: CatalogueCapability): Books {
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
        id: text(row.id),
        isbn: text(row.isbn),
        title: text(row.title),
        author: text(row.author),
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
