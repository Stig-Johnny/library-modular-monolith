import { DatabaseSync } from 'node:sqlite'

import {
  createControlledTransaction,
  createOwnerSql,
  createStatementOutbox,
  createStatementReceiptStore,
  type Manifest,
  type ModulePorts,
  type SqlResult,
  type SqlValue,
  type Statement,
} from '../commons/index.ts'

export type LendingCapability = {
  sql(strings: TemplateStringsArray, ...values: SqlValue[]): SqlResult
}

export type LendingDatabase = {
  patron: LendingCapability
  book: LendingCapability
  dailysheet: LendingCapability
  ports: ModulePorts
  close(): void
}

type LendingDb = {
  exec(text: string): void
  prepare(text: string): Statement
  isTransaction: boolean
  close(): void
}

const ALL_TABLES = [
  'patrons',
  'patron_holds',
  'patron_overdue_checkouts',
  'books',
  'dailysheet_holds',
  'dailysheet_checkouts',
  'lending_outbox',
  'lending_receipts',
  'lending_dead_letters',
] as const

function isConstraintError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const candidate = error as { code?: unknown; errcode?: unknown }
  if (candidate.code !== 'ERR_SQLITE_ERROR') return false
  if (typeof candidate.errcode !== 'number') return false
  return (candidate.errcode & 255) === 19
}

export function openLendingDatabase(
  path: string,
  manifest: Manifest,
): LendingDatabase {
  const db = new DatabaseSync(path) as unknown as LendingDb

  db.exec('CREATE TABLE IF NOT EXISTS patrons (patron_id TEXT PRIMARY KEY, patron_type TEXT NOT NULL, version INTEGER NOT NULL)')
  db.exec('CREATE TABLE IF NOT EXISTS patron_holds (patron_id TEXT NOT NULL, book_id TEXT NOT NULL, library_branch_id TEXT NOT NULL, till INTEGER NULL, PRIMARY KEY (patron_id, book_id))')
  db.exec('CREATE TABLE IF NOT EXISTS patron_overdue_checkouts (patron_id TEXT NOT NULL, book_id TEXT NOT NULL, library_branch_id TEXT NOT NULL, PRIMARY KEY (patron_id, book_id))')
  db.exec('CREATE TABLE IF NOT EXISTS books (book_id TEXT PRIMARY KEY, book_type TEXT NOT NULL, library_branch_id TEXT NOT NULL, state TEXT NOT NULL, by_patron TEXT NULL, till INTEGER NULL, version INTEGER NOT NULL)')
  db.exec('CREATE TABLE IF NOT EXISTS dailysheet_holds (book_id TEXT NOT NULL, patron_id TEXT NOT NULL, library_branch_id TEXT NOT NULL, till INTEGER NULL, status TEXT NOT NULL, PRIMARY KEY (book_id, patron_id))')
  db.exec('CREATE TABLE IF NOT EXISTS dailysheet_checkouts (book_id TEXT NOT NULL, patron_id TEXT NOT NULL, library_branch_id TEXT NOT NULL, status TEXT NOT NULL, PRIMARY KEY (book_id, patron_id))')
  db.exec("CREATE TABLE IF NOT EXISTS lending_outbox (seq INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL UNIQUE, aggregate_id TEXT NOT NULL, publisher_module TEXT NOT NULL, publisher_component TEXT NOT NULL, event_json TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0, attempts_json TEXT NOT NULL DEFAULT '{}', next_json TEXT NOT NULL DEFAULT '{}', dead_json TEXT NOT NULL DEFAULT '{}')")
  db.exec('CREATE TABLE IF NOT EXISTS lending_receipts (event_id TEXT NOT NULL, handler_id TEXT NOT NULL, PRIMARY KEY (event_id, handler_id))')
  db.exec('CREATE TABLE IF NOT EXISTS lending_dead_letters (event_id TEXT NOT NULL, handler_id TEXT NOT NULL, error TEXT NOT NULL, PRIMARY KEY (event_id, handler_id))')

  const prepareChecked = (checkedSql: string) => db.prepare(checkedSql)

  function capability(owner: string, ownTables: readonly string[]): LendingCapability {
    return createOwnerSql({
      owner,
      ownTables: [...ownTables],
      allTables: [...ALL_TABLES],
      prepareChecked,
    })
  }

  const patron = capability('patron', ['patrons', 'patron_holds', 'patron_overdue_checkouts'])
  const book = capability('book', ['books'])
  const dailysheet = capability('dailysheet', ['dailysheet_holds', 'dailysheet_checkouts'])

  const outbox = createStatementOutbox(
    {
      insert: db.prepare('INSERT INTO lending_outbox (event_id, aggregate_id, publisher_module, publisher_component, event_json) VALUES (?, ?, ?, ?, ?)'),
      unsent: db.prepare('SELECT * FROM lending_outbox WHERE sent = 0 ORDER BY seq ASC'),
      byEventId: db.prepare('SELECT * FROM lending_outbox WHERE event_id = ?'),
      markSent: db.prepare('UPDATE lending_outbox SET sent = 1 WHERE event_id = ?'),
      setDelivery: db.prepare('UPDATE lending_outbox SET attempts_json = ?, next_json = ?, dead_json = ? WHERE event_id = ?'),
    },
    isConstraintError,
  )

  const receipts = createStatementReceiptStore(
    {
      has: db.prepare('SELECT 1 FROM lending_receipts WHERE event_id = ? AND handler_id = ?'),
      insert: db.prepare('INSERT INTO lending_receipts (event_id, handler_id) VALUES (?, ?)'),
    },
    isConstraintError,
  )

  const transaction = createControlledTransaction({
    begin(): void {
      db.exec('BEGIN IMMEDIATE')
    },
    commit(): void {
      db.exec('COMMIT')
    },
    rollback(): void {
      db.exec('ROLLBACK')
    },
    isActive(): boolean {
      return db.isTransaction
    },
  })

  return {
    patron,
    book,
    dailysheet,
    ports: {
      manifest,
      outbox,
      receipts,
      transaction,
    },
    close(): void {
      db.close()
    },
  }
}
