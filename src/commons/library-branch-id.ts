import { err, ok, ValidationError, type Result } from './result.ts'

export type LibraryBranchId = string & {
  readonly __brand: 'LibraryBranchId'
}

export function libraryBranchIdOf(
  input: string,
): Result<LibraryBranchId, ValidationError> {
  const trimmed = input.trim()
  if (trimmed.length === 0) {
    return err(
      new ValidationError(
        'libraryBranchId',
        'library branch id must not be empty',
      ),
    )
  }
  // The brand is applied only after the input has been validated.
  return ok(trimmed as LibraryBranchId)
}
