import assert from 'node:assert/strict'
import test from 'node:test'

import { openCatalogue } from '../../src/catalogue/index.ts'
import {
  createRefusingReceiptStore,
  type DomainEvent,
  type OutboxEntry,
} from '../../src/commons/index.ts'
import { openLending } from '../../src/lending/index.ts'
import {
  outboxContract,
  receiptContract,
  transactionContract,
} from '../support/port-contracts.ts'
import { createSqliteTestDatabase } from '../support/sqlite.ts'

const openedDatabases: { close(): void }[] = []

function makeEvent(eventId: string, aggregateId: string): DomainEvent {
  return {
    eventId,
    type: 'TestEvent',
    schemaVersion: 1,
    occurredAt: 0,
    aggregateId,
    causationId: null,
    correlationId: 'contract',
    payload: {},
  }
}

function makeEntry(eventId: string, aggregateId: string): OutboxEntry {
  return {
    event: makeEvent(eventId, aggregateId),
    publisher: { module: 'contract', component: 'publisher' },
  }
}

outboxContract('SQLite lending outbox', () => {
  const opened = openLending(':memory:')
  openedDatabases.push(opened)
  return opened.ports.outbox
})

receiptContract('SQLite lending receipts', () => {
  const opened = openLending(':memory:')
  openedDatabases.push(opened)
  return opened.ports.receipts
})

transactionContract('SQLite lending transaction', () => {
  const opened = openLending(':memory:')
  openedDatabases.push(opened)
  return {
    transaction: opened.ports.transaction,
    outbox: opened.ports.outbox,
    receipts: opened.ports.receipts,
  }
})

outboxContract('SQLite catalogue outbox', () => {
  const opened = openCatalogue(':memory:')
  openedDatabases.push(opened)
  return opened.ports.outbox
})

test('createRefusingReceiptStore refuses has and record', () => {
  const receipts = createRefusingReceiptStore('catalogue')

  assert.throws(
    () => receipts.has('event-1', 'handler-1'),
    /module catalogue handles no events/,
  )
  assert.throws(
    () => receipts.record('event-1', 'handler-1'),
    /module catalogue handles no events/,
  )
})

test('SQLite outbox: a duplicate append names the event', () => {
  const { outbox } = createSqliteTestDatabase()
  outbox.append(makeEntry('duplicate', 'aggregate'))

  assert.throws(
    () => outbox.append(makeEntry('duplicate', 'aggregate')),
    /duplicate event: duplicate/,
  )
})

test('SQLite outbox: a later dead letter holds an earlier row of its aggregate', () => {
  const { outbox } = createSqliteTestDatabase()
  outbox.append(makeEntry('earlier', 'aggregate-held'))
  outbox.append(makeEntry('later', 'aggregate-held'))
  outbox.append(makeEntry('other', 'aggregate-other'))

  outbox.deadLetter('later', 'handler', new Error('permanent'), 1)

  assert.deepEqual(
    outbox.due(0).map((row) => row.event.eventId),
    ['other'],
  )
})

// Second security review: a transaction ended inside its work is not committed as if it held.
test('a transaction refuses to commit when its work ended the transaction', () => {
  const runtime = createSqliteTestDatabase()
  assert.throws(
    () => runtime.transaction(() => {
      runtime.db.exec('ROLLBACK')
    }),
    /transaction ended inside its work/,
  )
  assert.equal(runtime.db.isTransaction, false)
})

test('a transaction refuses asynchronous work and rolls it back', () => {
  const runtime = createSqliteTestDatabase()
  assert.throws(
    () => runtime.transaction(() => Promise.resolve(1)),
    /transaction work must be synchronous/,
  )
  assert.equal(runtime.db.isTransaction, false)
})

test('the contract databases are closed when done', () => {
  assert.ok(openedDatabases.length > 0)
  for (const opened of openedDatabases) opened.close()
})
