import { openLendingDatabase, type LendingDatabase } from './database.ts'
import {
  createBookQueries,
  registerBookHandlers,
  type BookHandlerDependencies,
  type BookQueries,
} from './book/index.ts'
import { manifest } from './module.ts'

export type Lending = BookQueries

export type LendingDependencies = Omit<
  BookHandlerDependencies,
  'capability'
> & { lending: LendingDatabase }

export function openLending(path: string): LendingDatabase {
  return openLendingDatabase(path, manifest)
}

export function createLending(dependencies: LendingDependencies): Lending {
  const { lending, bus, clock, ids } = dependencies
  const queries = createBookQueries(lending.book)
  registerBookHandlers({ capability: lending.book, bus, clock, ids })
  return queries
}
