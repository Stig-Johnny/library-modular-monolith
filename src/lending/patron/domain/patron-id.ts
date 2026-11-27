import {
  ok,
  trimmedNonEmpty,
  type Result,
  type ValidationError,
} from '../../../commons/index.ts'

export type PatronId = string & {
  readonly __brand: 'PatronId'
}

export function patronIdOf(input: string): Result<PatronId, ValidationError> {
  const trimmed = trimmedNonEmpty('patronId', input)
  if (!trimmed.ok) return trimmed
  // The brand is applied only after the input has been validated.
  return ok(trimmed.value as PatronId)
}
