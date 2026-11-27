import {
  err,
  ok,
  type IdGenerator,
  type Result,
  type ValidationError,
} from '../../commons/index.ts'
import { bookIdOf, type BookId } from '../domain/index.ts'

/**
 * Checks parsed catalogue fields in their input order and returns the first
 * rejection, or every validated value as a tuple.
 */
export function validatedBookFields<A, B>(
  first: Result<A, ValidationError>,
  second: Result<B, ValidationError>,
): Result<readonly [A, B], ValidationError>
export function validatedBookFields<A, B, C>(
  first: Result<A, ValidationError>,
  second: Result<B, ValidationError>,
  third: Result<C, ValidationError>,
): Result<readonly [A, B, C], ValidationError>
export function validatedBookFields(
  ...results: readonly Result<unknown, ValidationError>[]
): Result<readonly unknown[], ValidationError> {
  const values: unknown[] = []
  for (const result of results) {
    if (!result.ok) return err(result.error)
    values.push(result.value)
  }
  return ok(values)
}

/** Builds a catalogue entry with a fresh book id and hands it to the store. */
export function newCatalogueEntry<T>(
  ids: IdGenerator,
  build: (id: BookId) => T,
  add: (entry: T) => void,
): Result<T, ValidationError> {
  const id = bookIdOf(ids.next())
  if (!id.ok) return err(id.error)
  const entry = build(id.value)
  add(entry)
  return ok(entry)
}
