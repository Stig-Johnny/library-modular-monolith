import { bookIdOf } from '../../../catalogue/index.ts'
import {
  libraryBranchIdOf,
  readNullableInteger,
  readText,
  RowShapeError,
  valueOrThrow,
  type OwnerSql,
  type Row,
} from '../../../commons/index.ts'
import { patronIdOf } from '../../patron/index.ts'
import type {
  CheckoutStatus,
  HoldStatus,
  SheetCheckout,
  SheetHold,
} from '../domain/index.ts'
import type { Sheet } from '../application/ports.ts'

function holdStatusOf(row: Row): HoldStatus {
  const status = readText(row, 'status')
  if (
    status === 'Active' ||
    status === 'Canceled' ||
    status === 'Expired' ||
    status === 'CheckedOut'
  ) {
    return status
  }
  throw new RowShapeError('status', 'a hold status', status)
}

function checkoutStatusOf(row: Row): CheckoutStatus {
  const status = readText(row, 'status')
  if (
    status === 'CheckedOut' ||
    status === 'Returned' ||
    status === 'Overdue'
  ) {
    return status
  }
  throw new RowShapeError('status', 'a checkout status', status)
}

function identityOf(row: Row) {
  return {
    bookId: valueOrThrow(bookIdOf(readText(row, 'book_id'))),
    patronId: valueOrThrow(patronIdOf(readText(row, 'patron_id'))),
    libraryBranchId: valueOrThrow(
      libraryBranchIdOf(readText(row, 'library_branch_id')),
    ),
  }
}

function holdFromRow(row: Row): SheetHold {
  return {
    ...identityOf(row),
    till: readNullableInteger(row, 'till'),
    status: holdStatusOf(row),
  }
}

function checkoutFromRow(row: Row): SheetCheckout {
  return {
    ...identityOf(row),
    status: checkoutStatusOf(row),
  }
}

export function createSheet(db: OwnerSql): Sheet {
  return {
    saveHold(hold) {
      db.sql`
        INSERT INTO dailysheet_holds (book_id, patron_id, library_branch_id, till, status)
        VALUES (${hold.bookId}, ${hold.patronId}, ${hold.libraryBranchId}, ${hold.till}, ${hold.status})
        ON CONFLICT (book_id, patron_id) DO UPDATE SET
          library_branch_id = excluded.library_branch_id,
          till = excluded.till,
          status = excluded.status
      `
    },

    changeHoldStatus(bookId, patronId, status) {
      db.sql`
        UPDATE dailysheet_holds
        SET status = ${status}
        WHERE book_id = ${bookId} AND patron_id = ${patronId} AND status = 'Active'
      `
    },

    saveCheckout(checkout) {
      db.sql`
        INSERT INTO dailysheet_checkouts (book_id, patron_id, library_branch_id, status)
        VALUES (${checkout.bookId}, ${checkout.patronId}, ${checkout.libraryBranchId}, ${checkout.status})
        ON CONFLICT (book_id, patron_id) DO UPDATE SET
          library_branch_id = excluded.library_branch_id,
          status = excluded.status
      `
    },

    changeCheckoutStatus(bookId, patronId, status) {
      if (status === 'Overdue') {
        db.sql`
          UPDATE dailysheet_checkouts
          SET status = ${status}
          WHERE book_id = ${bookId} AND patron_id = ${patronId} AND status = 'CheckedOut'
        `
      } else {
        db.sql`
          UPDATE dailysheet_checkouts
          SET status = ${status}
          WHERE book_id = ${bookId} AND patron_id = ${patronId} AND status IN ('CheckedOut', 'Overdue')
        `
      }
    },
  }
}

export type DailysheetQueries = {
  sheetHolds(): SheetHold[]
  sheetCheckouts(): SheetCheckout[]
}

export function createDailysheetQueries(db: OwnerSql): DailysheetQueries {
  return {
    sheetHolds() {
      return db.sql`
        SELECT book_id, patron_id, library_branch_id, till, status
        FROM dailysheet_holds
        ORDER BY book_id, patron_id
      `.rows.map(holdFromRow)
    },

    sheetCheckouts() {
      return db.sql`
        SELECT book_id, patron_id, library_branch_id, status
        FROM dailysheet_checkouts
        ORDER BY book_id, patron_id
      `.rows.map(checkoutFromRow)
    },
  }
}
