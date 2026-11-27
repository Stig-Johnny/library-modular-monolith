import type { BookId, BookType } from '../../../catalogue/index.ts'
import type { LibraryBranchId } from '../../../commons/index.ts'
import type { PatronId } from '../../patron/index.ts'

type BookBase = {
  readonly bookId: BookId
  readonly bookType: BookType
  readonly libraryBranchId: LibraryBranchId
  readonly version: number
}

type Available = BookBase & {
  readonly state: 'Available'
}

type OnHold = BookBase & {
  readonly state: 'OnHold'
  readonly byPatron: PatronId
  readonly till: number | null
}

type CheckedOut = BookBase & {
  readonly state: 'CheckedOut'
  readonly byPatron: PatronId
}

export type Book = Available | OnHold | CheckedOut

export function newAvailableBook(input: {
  bookId: BookId
  bookType: BookType
  libraryBranchId: LibraryBranchId
}): Available {
  return {
    bookId: input.bookId,
    bookType: input.bookType,
    libraryBranchId: input.libraryBranchId,
    state: 'Available',
    version: 0,
  }
}

function availableAtNextVersion(book: Book): Available {
  return {
    bookId: book.bookId,
    bookType: book.bookType,
    libraryBranchId: book.libraryBranchId,
    state: 'Available',
    version: book.version + 1,
  }
}

export function placeOnHold(
  book: Book,
  patronId: PatronId,
  till: number | null,
): Book {
  if (book.state !== 'Available') return book
  return {
    ...book,
    state: 'OnHold',
    byPatron: patronId,
    till,
    version: book.version + 1,
  }
}

// F2: cancel and expiry release a hold only for the patron who actually holds the book.
export function releaseHold(book: Book, patronId: PatronId): Book {
  if (book.state !== 'OnHold' || book.byPatron !== patronId) return book
  return availableAtNextVersion(book)
}

// S17: only the patron holding the copy may check it out.
export function checkOut(book: Book, patronId: PatronId): Book {
  if (book.state !== 'OnHold' || book.byPatron !== patronId) return book
  return {
    bookId: book.bookId,
    bookType: book.bookType,
    libraryBranchId: book.libraryBranchId,
    state: 'CheckedOut',
    byPatron: patronId,
    version: book.version + 1,
  }
}

// S17/F2: only the patron holding the copy may return it.
export function returnBook(book: Book, patronId: PatronId): Book {
  if (book.state !== 'CheckedOut') return book
  if (book.byPatron !== patronId) return book
  return availableAtNextVersion(book)
}

export function isOnHoldByAnotherPatron(
  book: Book,
  patronId: PatronId,
): book is OnHold {
  return book.state === 'OnHold' && book.byPatron !== patronId
}
