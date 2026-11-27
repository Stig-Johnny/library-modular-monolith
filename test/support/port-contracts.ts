import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DuplicateReceiptError,
  NestedTransactionError,
  type DomainEvent,
  type OutboxEntry,
  type OutboxStore,
  type ReceiptStore,
  type Transaction,
} from '../../src/commons/index.ts'

function makeEvent(eventId: string, aggregateId = eventId): DomainEvent {
  return {
    eventId,
    type: 'ContractEvent',
    schemaVersion: 1,
    occurredAt: 0,
    aggregateId,
    causationId: null,
    correlationId: 'contract',
    payload: {},
  }
}

function makeEntry(eventId: string, aggregateId = eventId): OutboxEntry {
  return {
    event: makeEvent(eventId, aggregateId),
    publisher: { module: 'contract', component: 'publisher' },
  }
}

function ids(rows: readonly { event: DomainEvent }[]): string[] {
  return rows.map((row) => row.event.eventId)
}

export function outboxContract(name: string, make: () => OutboxStore): void {
  test(`${name}: append order is due() order`, () => {
    const outbox = make()
    for (const eventId of ['first', 'second', 'third']) {
      outbox.append(makeEntry(eventId))
    }

    const rows = outbox.due(0)
    assert.deepEqual(ids(rows), ['first', 'second', 'third'])
    for (let index = 1; index < rows.length; index += 1) {
      const current = rows[index]
      const previous = rows[index - 1]
      assert.ok(current !== undefined && previous !== undefined)
      assert.ok(current.seq > previous.seq)
    }
  })

  test(`${name}: due() skips a sent row`, () => {
    const outbox = make()
    outbox.append(makeEntry('sent-row'))
    outbox.append(makeEntry('pending-row'))

    outbox.markSent('sent-row')

    assert.deepEqual(ids(outbox.due(0)), ['pending-row'])
  })

  test(`${name}: due() skips a dead-lettered row`, () => {
    const outbox = make()
    outbox.append(makeEntry('dead-row', 'aggregate-dead'))
    outbox.append(makeEntry('live-row', 'aggregate-live'))

    outbox.deadLetter('dead-row', 'handler', new Error('permanent'), 1)

    assert.deepEqual(ids(outbox.due(0)), ['live-row'])
  })

  test(`${name}: due() skips every row of a held aggregate`, () => {
    const outbox = make()
    outbox.append(makeEntry('held-1', 'aggregate-held'))
    outbox.append(makeEntry('held-2', 'aggregate-held'))
    outbox.append(makeEntry('other-1', 'aggregate-other'))

    outbox.deadLetter('held-1', 'handler', new Error('permanent'), 1)

    assert.deepEqual(ids(outbox.due(0)), ['other-1'])

    outbox.append(makeEntry('held-3', 'aggregate-held'))
    assert.deepEqual(ids(outbox.due(0)), ['other-1'])
  })

  test(`${name}: due() skips a backoff row and the later rows of its aggregate`, () => {
    const outbox = make()
    outbox.append(makeEntry('retry-1', 'aggregate-a'))
    outbox.append(makeEntry('retry-2', 'aggregate-a'))
    outbox.append(makeEntry('other-1', 'aggregate-b'))

    outbox.failed('retry-1', 'handler', new Error('temporary'), 1, 100)

    assert.deepEqual(ids(outbox.due(0)), ['other-1'])
    assert.deepEqual(ids(outbox.due(99)), ['other-1'])
    assert.deepEqual(ids(outbox.due(100)), ['retry-1', 'retry-2', 'other-1'])
  })

  test(`${name}: a row is due again at exactly nextAttemptAt`, () => {
    const outbox = make()
    outbox.append(makeEntry('retry', 'aggregate-a'))

    outbox.failed('retry', 'handler', new Error('temporary'), 1, 50)

    assert.deepEqual(ids(outbox.due(49)), [])
    assert.deepEqual(ids(outbox.due(50)), ['retry'])
  })

  test(`${name}: failed() attempts appear in the due row's attempts`, () => {
    const outbox = make()
    outbox.append(makeEntry('retry', 'aggregate-a'))

    outbox.failed('retry', 'handler-1', new Error('temporary'), 1, 0)
    outbox.failed('retry', 'handler-2', new Error('temporary'), 3, 0)

    const row = outbox.due(0)[0]
    assert.ok(row !== undefined)
    assert.equal(row.attempts['handler-1'], 1)
    assert.equal(row.attempts['handler-2'], 3)
  })

  test(`${name}: deadLetter() stops the row and holds only its aggregate`, () => {
    const outbox = make()
    outbox.append(makeEntry('dead-row', 'aggregate-dead'))
    outbox.append(makeEntry('later-row', 'aggregate-dead'))
    outbox.append(makeEntry('other-row', 'aggregate-other'))

    outbox.deadLetter('dead-row', 'handler', new Error('permanent'), 2)

    assert.deepEqual(ids(outbox.due(0)), ['other-row'])
  })

  test(`${name}: append of a duplicate eventId throws`, () => {
    const outbox = make()
    outbox.append(makeEntry('duplicate'))

    assert.throws(() => outbox.append(makeEntry('duplicate')))
  })

  test(`${name}: unknown eventIds throw in markSent, failed and deadLetter`, () => {
    const outbox = make()
    outbox.append(makeEntry('known'))

    assert.throws(() => outbox.markSent('missing'))
    assert.throws(() => outbox.failed('missing', 'handler', new Error('x'), 1, 0))
    assert.throws(() => outbox.deadLetter('missing', 'handler', new Error('x'), 1))
  })

  test(`${name}: mutating the appended event or a due() row does not change the store`, () => {
    const outbox = make()
    const entry = makeEntry('original', 'aggregate-original')
    outbox.append(entry)

    entry.event.eventId = 'mutated-after-append'
    entry.event.aggregateId = 'mutated-aggregate'
    entry.publisher.module = 'mutated-module'

    const firstRow = outbox.due(0)[0]
    assert.ok(firstRow !== undefined)
    firstRow.event.eventId = 'mutated-after-due'
    firstRow.event.aggregateId = 'mutated-after-due'
    firstRow.publisher.module = 'mutated-after-due'

    const secondRow = outbox.due(0)[0]
    assert.ok(secondRow !== undefined)
    assert.equal(secondRow.event.eventId, 'original')
    assert.equal(secondRow.event.aggregateId, 'aggregate-original')
    assert.equal(secondRow.publisher.module, 'contract')
  })
}

export function receiptContract(name: string, make: () => ReceiptStore): void {
  test(`${name}: has() is false then true after record`, () => {
    const receipts = make()

    assert.equal(receipts.has('event-1', 'handler-1'), false)
    receipts.record('event-1', 'handler-1')
    assert.equal(receipts.has('event-1', 'handler-1'), true)
  })

  test(`${name}: a second record of the same pair throws DuplicateReceiptError`, () => {
    const receipts = make()
    receipts.record('event-1', 'handler-1')

    assert.throws(
      () => receipts.record('event-1', 'handler-1'),
      (error: unknown) => error instanceof DuplicateReceiptError,
    )
    assert.equal(receipts.has('event-1', 'handler-1'), true)
  })

  test(`${name}: the same eventId with another handlerId is a separate receipt`, () => {
    const receipts = make()
    receipts.record('event-1', 'handler-1')
    receipts.record('event-1', 'handler-2')

    assert.equal(receipts.has('event-1', 'handler-1'), true)
    assert.equal(receipts.has('event-1', 'handler-2'), true)
  })
}

export function transactionContract(
  name: string,
  make: () => {
    transaction: Transaction
    outbox: OutboxStore
    receipts: ReceiptStore
  },
): void {
  test(`${name}: a throw inside rolls back an append and a record`, () => {
    const { transaction, outbox, receipts } = make()

    assert.throws(
      () =>
        transaction(() => {
          outbox.append(makeEntry('rolled-back'))
          receipts.record('rolled-back', 'handler-1')
          throw new Error('abort')
        }),
      /abort/,
    )

    assert.deepEqual(ids(outbox.due(0)), [])
    assert.equal(receipts.has('rolled-back', 'handler-1'), false)
  })

  test(`${name}: a value returned from work is returned`, () => {
    const { transaction } = make()

    assert.equal(transaction(() => 42), 42)
    const value = { ok: true }
    assert.equal(transaction(() => value), value)
  })

  test(`${name}: a nested call throws NestedTransactionError and the outer commits`, () => {
    const { transaction, outbox, receipts } = make()

    transaction(() => {
      assert.throws(() => transaction(() => {}), NestedTransactionError)
      outbox.append(makeEntry('committed'))
      receipts.record('committed', 'handler-1')
    })

    assert.deepEqual(ids(outbox.due(0)), ['committed'])
    assert.equal(receipts.has('committed', 'handler-1'), true)
  })
}
