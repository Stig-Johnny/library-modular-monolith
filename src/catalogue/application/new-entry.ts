import {
  err,
  ok,
  type IdGenerator,
  type Result,
  type ValidationError,
} from '../../commons/index.ts'
import { bookIdOf, type BookId } from '../domain/index.ts'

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
