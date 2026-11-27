import assert from 'node:assert/strict'
import test from 'node:test'

import {
  newEvent,
  type OutboxRow,
  type OutboxStore,
} from '../src/commons/index.ts'
import { drainUntilSettled } from '../src/main.ts'

function dueRow(type: string, eventId: string): OutboxRow {
  return {
    seq: 1,
    event: newEvent({
      type,
      aggregateId: 'aggregate-1',
      payload: {},
      eventId,
      occurredAt: 0,
      correlationId: 'drain-test',
      causationId: null,
    }),
    publisher: { module: 'test', component: 'test' },
    attempts: {},
  }
}

function fakeOutbox(rows: OutboxRow[]): OutboxStore {
  return {
    append() {
      throw new Error('append is not used')
    },
    due() {
      return rows
    },
    markSent() {},
    failed() {},
    deadLetter() {},
  }
}

test('S-2: drain throws when deliveries never settle', () => {
  let calls = 0
  const dispatcher = {
    dispatchOnce(): number {
      calls += 1
      return 1
    },
  }

  assert.throws(
    () => drainUntilSettled(dispatcher, [], 3),
    /drain did not settle after 3 passes/,
  )
  assert.equal(calls, 3)
})

test('S-2: drain throws naming an event that is still due', () => {
  const dispatcher = { dispatchOnce: (): number => 0 }
  const outbox = fakeOutbox([dueRow('BookPlacedOnHold', 'event-1')])

  assert.throws(
    () => drainUntilSettled(dispatcher, [outbox], 3),
    /drain left undelivered events: BookPlacedOnHold event-1/,
  )
})

test('S-2: drain returns when nothing is due', () => {
  let calls = 0
  const dispatcher = {
    dispatchOnce(): number {
      calls += 1
      return 0
    },
  }
  const outbox = fakeOutbox([])

  drainUntilSettled(dispatcher, [outbox], 3)
  assert.equal(calls, 1)
})
