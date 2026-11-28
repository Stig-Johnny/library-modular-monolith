import { bookIdOf } from '../../../catalogue/index.ts'
import {
  AggregateRootIsStale,
  libraryBranchIdOf,
  readInteger,
  readNullableInteger,
  readText,
  valueOrThrow,
  type OwnerSql,
  type Row,
} from '../../../commons/index.ts'
import {
  patronIdOf,
  patronTypeOf,
  type Hold,
  type OverdueCheckout,
  type Patron,
  type PatronId,
} from '../domain/index.ts'
import type { Patrons } from '../application/ports.ts'

function holdsOf(db: OwnerSql, patronId: PatronId): Hold[] {
  return db.sql`
    SELECT book_id, library_branch_id, till
    FROM patron_holds
    WHERE patron_id = ${patronId}
    ORDER BY book_id
  `.rows.map((row: Row) => ({
    bookId: valueOrThrow(bookIdOf(readText(row, 'book_id'))),
    libraryBranchId: valueOrThrow(
      libraryBranchIdOf(readText(row, 'library_branch_id')),
    ),
    till: readNullableInteger(row, 'till'),
  }))
}

export type PatronQueries = {
  patronHolds(patronId: PatronId): Hold[]
}

export function createPatronQueries(db: OwnerSql): PatronQueries {
  return {
    patronHolds(patronId) {
      return holdsOf(db, patronId)
    },
  }
}

function overdueCheckoutsOf(
  db: OwnerSql,
  patronId: PatronId,
): OverdueCheckout[] {
  return db.sql`
    SELECT book_id, library_branch_id
    FROM patron_overdue_checkouts
    WHERE patron_id = ${patronId}
    ORDER BY book_id
  `.rows.map((row: Row) => ({
    bookId: valueOrThrow(bookIdOf(readText(row, 'book_id'))),
    libraryBranchId: valueOrThrow(
      libraryBranchIdOf(readText(row, 'library_branch_id')),
    ),
  }))
}

function writeHolds(db: OwnerSql, patronId: PatronId, holds: readonly Hold[]): void {
  db.sql`DELETE FROM patron_holds WHERE patron_id = ${patronId}`
  for (const hold of holds) {
    db.sql`
      INSERT INTO patron_holds (patron_id, book_id, library_branch_id, till)
      VALUES (${patronId}, ${hold.bookId}, ${hold.libraryBranchId}, ${hold.till})
    `
  }
}

function writeOverdueCheckouts(
  db: OwnerSql,
  patronId: PatronId,
  checkouts: readonly OverdueCheckout[],
): void {
  db.sql`DELETE FROM patron_overdue_checkouts WHERE patron_id = ${patronId}`
  for (const checkout of checkouts) {
    db.sql`
      INSERT INTO patron_overdue_checkouts (patron_id, book_id, library_branch_id)
      VALUES (${patronId}, ${checkout.bookId}, ${checkout.libraryBranchId})
    `
  }
}

export function createPatrons(db: OwnerSql): Patrons {
  function find(patronId: PatronId): Patron | undefined {
    const row = db.sql`
      SELECT patron_id, patron_type, version
      FROM patrons
      WHERE patron_id = ${patronId}
    `.rows[0]
    if (row === undefined) return undefined
    return {
      patronId: valueOrThrow(patronIdOf(readText(row, 'patron_id'))),
      patronType: valueOrThrow(patronTypeOf(readText(row, 'patron_type'))),
      holds: holdsOf(db, patronId),
      overdueCheckouts: overdueCheckoutsOf(db, patronId),
      version: readInteger(row, 'version'),
    }
  }

  return {
    find,

    insert(patron: Patron): void {
      db.sql`
        INSERT INTO patrons (patron_id, patron_type, version)
        VALUES (${patron.patronId}, ${patron.patronType}, ${patron.version})
      `
      writeHolds(db, patron.patronId, patron.holds)
      writeOverdueCheckouts(db, patron.patronId, patron.overdueCheckouts)
    },

    // F10: the old version is the write guard; no matching row means another writer won.
    save(patron: Patron, expectedVersion: number): void {
      const result = db.sql`
        UPDATE patrons
        SET patron_type = ${patron.patronType}, version = ${patron.version}
        WHERE patron_id = ${patron.patronId} AND version = ${expectedVersion}
      `
      if (result.changes === 0) {
        throw new AggregateRootIsStale('Patron', patron.patronId)
      }
      writeHolds(db, patron.patronId, patron.holds)
      writeOverdueCheckouts(db, patron.patronId, patron.overdueCheckouts)
    },
  }
}
