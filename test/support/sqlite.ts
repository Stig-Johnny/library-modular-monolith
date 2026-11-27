import { DatabaseSync } from 'node:sqlite'

import {
  createControlledTransaction,
  createStatementOutbox,
  createStatementReceiptStore,
  type OutboxStore,
  type ReceiptStore,
  type Statement,
  type Transaction,
} from '../../src/commons/index.ts'

export type SqliteTestDatabase = {
  outbox: OutboxStore
  receipts: ReceiptStore
  transaction: Transaction
  db: DatabaseSync
}

const OUTBOX_TABLE = 'CREATE TABLE test_outbox (' +
  'seq INTEGER PRIMARY KEY AUTOINCREMENT, ' +
  'event_id TEXT NOT NULL UNIQUE, ' +
  'aggregate_id TEXT NOT NULL, ' +
  'publisher_module TEXT NOT NULL, ' +
  'publisher_component TEXT NOT NULL, ' +
  'event_json TEXT NOT NULL, ' +
  'sent INTEGER NOT NULL DEFAULT 0, ' +
  "attempts_json TEXT NOT NULL DEFAULT '{}', " +
  "next_json TEXT NOT NULL DEFAULT '{}', " +
  "dead_json TEXT NOT NULL DEFAULT '{}')"

const RECEIPTS_TABLE = 'CREATE TABLE test_receipts (' +
  'event_id TEXT NOT NULL, ' +
  'handler_id TEXT NOT NULL, ' +
  'PRIMARY KEY (event_id, handler_id))'

function isConstraintError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const candidate = error as { code?: unknown; errcode?: unknown }
  if (candidate.code !== 'ERR_SQLITE_ERROR') return false
  if (typeof candidate.errcode !== 'number') return false
  return (candidate.errcode & 255) === 19
}

export function createSqliteTestDatabase(): SqliteTestDatabase {
  const db = new DatabaseSync(':memory:')
  db.exec(OUTBOX_TABLE)
  db.exec(RECEIPTS_TABLE)

  const outbox = createStatementOutbox(
    {
      insert: db.prepare(
        'INSERT INTO test_outbox ' +
          '(event_id, aggregate_id, publisher_module, publisher_component, event_json) ' +
          'VALUES (?, ?, ?, ?, ?)',
      ) as unknown as Statement,
      unsent: db.prepare(
        'SELECT * FROM test_outbox WHERE sent = 0 ORDER BY seq ASC',
      ) as unknown as Statement,
      byEventId: db.prepare(
        'SELECT * FROM test_outbox WHERE event_id = ?',
      ) as unknown as Statement,
      markSent: db.prepare(
        'UPDATE test_outbox SET sent = 1 WHERE event_id = ?',
      ) as unknown as Statement,
      setDelivery: db.prepare(
        'UPDATE test_outbox SET attempts_json = ?, next_json = ?, dead_json = ? ' +
          'WHERE event_id = ?',
      ) as unknown as Statement,
    },
    isConstraintError,
  )

  const receipts = createStatementReceiptStore(
    {
      has: db.prepare(
        'SELECT 1 FROM test_receipts WHERE event_id = ? AND handler_id = ?',
      ) as unknown as Statement,
      insert: db.prepare(
        'INSERT INTO test_receipts (event_id, handler_id) VALUES (?, ?)',
      ) as unknown as Statement,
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
    isActive(): boolean {
      return db.isTransaction
    },
    rollback(): void {
      db.exec('ROLLBACK')
    },
  })

  return { outbox, receipts, transaction, db }
}
