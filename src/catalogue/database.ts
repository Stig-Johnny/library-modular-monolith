import { DatabaseSync } from 'node:sqlite'

import {
  createControlledTransaction,
  createOwnerSql,
  createRefusingReceiptStore,
  createStatementOutbox,
  type Manifest,
  type ModulePorts,
  type SqlResult,
  type SqlValue,
  type Statement,
} from '../commons/index.ts'

export type CatalogueCapability = {
  sql(strings: TemplateStringsArray, ...values: SqlValue[]): SqlResult
}

export type CatalogueDatabase = {
  capability: CatalogueCapability
  ports: ModulePorts
  close(): void
}

type CatalogueDb = {
  exec(text: string): void
  prepare(text: string): Statement
  isTransaction: boolean
  close(): void
}

const OWN_TABLES = [
  'catalogue_book',
  'catalogue_book_instance',
  'catalogue_outbox',
] as const

const ALL_TABLES = [
  'catalogue_book',
  'catalogue_book_instance',
  'catalogue_outbox',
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

export function openCatalogueDatabase(
  path: string,
  manifest: Manifest,
): CatalogueDatabase {
  const db = new DatabaseSync(path) as unknown as CatalogueDb

  db.exec('CREATE TABLE IF NOT EXISTS catalogue_book (id TEXT PRIMARY KEY, isbn TEXT NOT NULL UNIQUE, title TEXT NOT NULL, author TEXT NOT NULL)')
  db.exec('CREATE TABLE IF NOT EXISTS catalogue_book_instance (id TEXT PRIMARY KEY, isbn TEXT NOT NULL, book_type TEXT NOT NULL, library_branch_id TEXT NOT NULL)')
  db.exec("CREATE TABLE IF NOT EXISTS catalogue_outbox (seq INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL UNIQUE, aggregate_id TEXT NOT NULL, publisher_module TEXT NOT NULL, publisher_component TEXT NOT NULL, event_json TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0, attempts_json TEXT NOT NULL DEFAULT '{}', next_json TEXT NOT NULL DEFAULT '{}', dead_json TEXT NOT NULL DEFAULT '{}')")

  const prepareChecked = (checkedSql: string) => db.prepare(checkedSql)

  const capability = createOwnerSql({
    owner: 'catalogue',
    ownTables: [...OWN_TABLES],
    allTables: [...ALL_TABLES],
    prepareChecked,
  })

  const outbox = createStatementOutbox(
    {
      insert: db.prepare('INSERT INTO catalogue_outbox (event_id, aggregate_id, publisher_module, publisher_component, event_json) VALUES (?, ?, ?, ?, ?)'),
      unsent: db.prepare('SELECT * FROM catalogue_outbox WHERE sent = 0 ORDER BY seq ASC'),
      byEventId: db.prepare('SELECT * FROM catalogue_outbox WHERE event_id = ?'),
      markSent: db.prepare('UPDATE catalogue_outbox SET sent = 1 WHERE event_id = ?'),
      setDelivery: db.prepare('UPDATE catalogue_outbox SET attempts_json = ?, next_json = ?, dead_json = ? WHERE event_id = ?'),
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
    capability,
    ports: {
      manifest,
      outbox,
      receipts: createRefusingReceiptStore('catalogue'),
      transaction,
    },
    close(): void {
      db.close()
    },
  }
}
