import { err, ok, ValidationError, type Result } from '../../../commons/index.ts'

export type PatronId = string & {
  readonly __brand: 'PatronId'
}

export function patronIdOf(input: string): Result<PatronId, ValidationError> {
  const trimmed = input.trim()
  if (trimmed.length === 0) {
    return err(new ValidationError('patronId', 'patron id must not be empty'))
  }
  // The brand is applied only after the input has been validated.
  return ok(trimmed as PatronId)
}
