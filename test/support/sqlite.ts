import { DatabaseSync } from 'node:sqlite'

import {
  createControlledTransaction,
  createStatementOutbox,
  isConstraintError,
  type OutboxStore,
  type Statement,
  type Transaction,
} from '../../src/commons/index.ts'

export type SqliteTestDatabase = {
  outbox: OutboxStore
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

export function createSqliteTestDatabase(): SqliteTestDatabase {
  const db = new DatabaseSync(':memory:')
  db.exec(OUTBOX_TABLE)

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

  return { outbox, transaction, db }
}
