import type { Isbn } from './isbn.ts'
import { err, ok, ValidationError, type Result } from './result.ts'

export type BookId = string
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
  readonly libraryBranchId: string
}

export function bookTitleOf(input: string): Result<BookTitle, ValidationError> {
  const trimmed = input.trim()
  if (trimmed.length === 0) {
    return err(new ValidationError('title', 'title must not be empty'))
  }
  return ok(trimmed)
}

export function authorOf(input: string): Result<Author, ValidationError> {
  const trimmed = input.trim()
  if (trimmed.length === 0) {
    return err(new ValidationError('author', 'author must not be empty'))
  }
  return ok(trimmed)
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
