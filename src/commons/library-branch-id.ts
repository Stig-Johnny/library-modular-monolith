import {
  ok,
  trimmedNonEmpty,
  type Result,
  type ValidationError,
} from './result.ts'

export type LibraryBranchId = string & {
  readonly __brand: 'LibraryBranchId'
}

export function libraryBranchIdOf(
  input: string,
): Result<LibraryBranchId, ValidationError> {
  const trimmed = trimmedNonEmpty('libraryBranchId', input)
  if (!trimmed.ok) return trimmed
  // The brand is applied only after the input has been validated.
  return ok(trimmed.value as LibraryBranchId)
}
