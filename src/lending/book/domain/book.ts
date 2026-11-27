import type { BookId, BookType } from '../../../catalogue/index.ts'

type BookBase = {
  readonly bookId: BookId
  readonly bookType: BookType
  readonly libraryBranchId: string
  readonly version: number
}

export type Available = BookBase & {
  readonly state: 'Available'
}

export type OnHold = BookBase & {
  readonly state: 'OnHold'
  readonly byPatron: string
  readonly till: number | null
}

export type CheckedOut = BookBase & {
  readonly state: 'CheckedOut'
  readonly byPatron: string
}

export type Book = Available | OnHold | CheckedOut

export function newAvailableBook(input: {
  bookId: BookId
  bookType: BookType
  libraryBranchId: string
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
  patronId: string,
  till: number | null,
): Book {
  if (book.state !== 'Available') return book
  return {
    bookId: book.bookId,
    bookType: book.bookType,
    libraryBranchId: book.libraryBranchId,
    state: 'OnHold',
    byPatron: patronId,
    till,
    version: book.version + 1,
  }
}

// F2: cancel and expiry release a hold only for the patron who actually holds the book.
export function cancelHold(book: Book, patronId: string): Book {
  if (book.state !== 'OnHold' || book.byPatron !== patronId) return book
  return availableAtNextVersion(book)
}

export function expireHold(book: Book, patronId: string): Book {
  if (book.state !== 'OnHold' || book.byPatron !== patronId) return book
  return availableAtNextVersion(book)
}

// S17: only the patron holding the copy may check it out.
export function checkOut(book: Book, patronId: string): Book {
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

export function returnBook(book: Book): Book {
  if (book.state !== 'CheckedOut') return book
  return availableAtNextVersion(book)
}

export function isOnHoldByAnotherPatron(book: Book, patronId: string): boolean {
  return book.state === 'OnHold' && book.byPatron !== patronId
}
