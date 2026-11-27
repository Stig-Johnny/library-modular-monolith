import type { Isbn } from './isbn.ts'
import {
  err,
  ok,
  ValidationError,
  type LibraryBranchId,
  type Result,
} from '../../commons/index.ts'

export type BookId = string & { readonly __brand: 'BookId' }
export type BookType = 'Restricted' | 'Circulating'
export type BookTitle = string
export type Author = string

export type Book = {
  readonly id: BookId
  readonly isbn: Isbn
  readonly title: BookTitle
  readonly author: Author
}

export type BookInstance = {
  readonly id: BookId
  readonly isbn: Isbn
  readonly bookType: BookType
  readonly libraryBranchId: LibraryBranchId
}

function trimmedNonEmpty(
  field: string,
  input: string,
): Result<string, ValidationError> {
  const trimmed = input.trim()
  if (trimmed.length === 0) {
    return err(new ValidationError(field, `${field} must not be empty`))
  }
  return ok(trimmed)
}

export function bookIdOf(input: string): Result<BookId, ValidationError> {
  const trimmed = trimmedNonEmpty('bookId', input)
  if (!trimmed.ok) return trimmed
  // The brand is applied only after the input has been validated.
  return ok(trimmed.value as BookId)
}

export function bookTitleOf(input: string): Result<BookTitle, ValidationError> {
  return trimmedNonEmpty('title', input)
}

export function authorOf(input: string): Result<Author, ValidationError> {
  return trimmedNonEmpty('author', input)
}

export function bookTypeOf(input: string): Result<BookType, ValidationError> {
  if (input === 'Restricted' || input === 'Circulating') return ok(input)
  return err(
    new ValidationError(
      'bookType',
      'book type must be Restricted or Circulating',
    ),
  )
}
