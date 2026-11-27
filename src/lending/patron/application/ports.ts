import type { BookId } from '../../../catalogue/index.ts'
import type {
  Clock,
  IdGenerator,
  Publisher,
} from '../../../commons/index.ts'
import type { BookForHold, Patron, PatronId } from '../domain/index.ts'

export type AvailableBook = BookForHold

export type FindAvailableBook = (bookId: BookId) => AvailableBook | null

export type FindBookOnHold = (
  bookId: BookId,
  patronId: PatronId,
) => AvailableBook | null

export type FindCheckedOutBook = (
  bookId: BookId,
  patronId: PatronId,
) => AvailableBook | null

export type Patrons = {
  find(patronId: PatronId): Patron | undefined
  insert(patron: Patron): void
  save(patron: Patron, expectedVersion: number): void
}

export type ApplicationPorts = {
  patrons: Patrons
  findAvailableBook: FindAvailableBook
  findBookOnHold: FindBookOnHold
  findCheckedOutBook: FindCheckedOutBook
  publish: Publisher
  clock: Clock
  ids: IdGenerator
}
