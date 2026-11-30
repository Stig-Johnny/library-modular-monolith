import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'

import {
  newEvent,
  type OutboxRow,
  type OutboxStore,
} from '../src/commons/index.ts'
import { createLibrary, drainUntilSettled } from '../src/main.ts'
import { addBook, flowLogFile, openTestLibrary } from './support/library.ts'
import { FakeClock } from './support/memory.ts'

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

test("G5/F5: recordFlow creates its flow's log empty at once, and empties it again when the flow is recorded again", () => {
  const { library, flowLogDir } = openTestLibrary()
  const file = flowLogFile(flowLogDir, 'add-book-instance')

  library.recordFlow('add-book-instance')
  assert.equal(existsSync(file), true)
  assert.equal(readFileSync(file, 'utf8'), '')

  // A recorded command is one line in exactly the format flows.ts reads.
  addBook(library, '0321125215')
  assert.equal(
    readFileSync(file, 'utf8'),
    '{"flow":"add-book-instance","seq":1,"sender":"actor","receiver":"catalogue","kind":"call","name":"AddBook","publication":null}\n',
  )

  library.recordFlow('add-book-instance')
  assert.equal(readFileSync(file, 'utf8'), '')
  library.close()
})

test('G5: recordFlow throws without a flowLog, and for a name that is not a flow name', () => {
  const unlogged = createLibrary({
    catalogueDatabase: ':memory:',
    lendingDatabase: ':memory:',
    clock: new FakeClock(),
    ids: { next: (): string => 'id-1' },
  })
  assert.throws(() => unlogged.recordFlow('add-book-instance'), /recordFlow needs createLibrary\(\{ flowLog \}\)/)
  unlogged.close()

  const { library } = openTestLibrary()
  assert.throws(() => library.recordFlow('../add-book-instance'), /not a flow name: \.\.\/add-book-instance/)
  library.close()
})
