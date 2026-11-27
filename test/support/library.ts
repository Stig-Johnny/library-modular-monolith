// The whole application for flow tests: both modules wired by src/main.ts, in memory, with a
// fake clock and predictable ids.
import assert from 'node:assert/strict'

import { bookIdOf, type BookId } from '../../src/catalogue/index.ts'
import { patronIdOf, type PatronId } from '../../src/lending/patron/index.ts'
import { createLibrary, type Library } from '../../src/main.ts'
import { FakeClock } from './memory.ts'

export const DAY = 86_400_000

export function openTestLibrary(): { library: Library; clock: FakeClock } {
  const clock = new FakeClock(1_000_000)
  let next = 0
  const ids = {
    next(): string {
      next += 1
      return `id-${next}`
    },
  }
  const library = createLibrary({ catalogueDatabase: ':memory:', lendingDatabase: ':memory:', clock, ids })
  return { library, clock }
}

/** Catalogue a book and one copy of it; returns the copy's id. */
export function addCopy(library: Library, copy: { isbn: string; bookType: string; libraryBranchId: string }): BookId {
  const book = library.catalogue.addBook({ isbn: copy.isbn, title: 'Domain-Driven Design', author: 'Eric Evans' })
  assert.ok(book.ok)
  const instance = library.catalogue.addBookInstance(copy)
  assert.ok(instance.ok)
  return instance.value.id
}

export function bookId(input: string): BookId {
  const parsed = bookIdOf(input)
  assert.ok(parsed.ok)
  return parsed.value
}

export function patronId(input: string): PatronId {
  const parsed = patronIdOf(input)
  assert.ok(parsed.ok)
  return parsed.value
}
