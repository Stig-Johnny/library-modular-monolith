import { err, ok, ValidationError, type Result } from '../../commons/index.ts'

export type Isbn = string & { readonly __brand: 'Isbn' }

function isDigit(character: string): boolean {
  return character >= '0' && character <= '9'
}

function isValid(isbn: string): boolean {
  if (isbn.length !== 10) return false
  for (let index = 0; index < 9; index += 1) {
    if (!isDigit(isbn.charAt(index))) return false
  }
  const last = isbn.charAt(9)
  return isDigit(last) || last === 'X'
}

export function isbnOf(input: string): Result<Isbn, ValidationError> {
  if (!isValid(input)) {
    return err(
      new ValidationError(
        'isbn',
        'ISBN must be nine digits followed by a digit or X',
      ),
    )
  }
  // The brand is applied only after the input has been validated.
  return ok(input as Isbn)
}
