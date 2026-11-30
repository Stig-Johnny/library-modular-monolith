import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createBus,
  createDispatcher,
  DuplicateReceiptError,
  type Bus,
  type Clock,
  type DomainEvent,
  type FlowRecorder,
  type Manifest,
  type OutboxEntry,
  type OutboxRow,
  type OutboxStore,
  type ReceiptStore,
} from '../../src/commons/index.ts'
import {
  createMemoryModule,
  createTransaction,
  FakeClock,
  MemoryOutbox,
  MemoryReceiptStore,
  type SnapshotStore,
} from '../support/memory.ts'

function makeEvent(type: string, eventId: string, aggregateId: string): DomainEvent {
  return {
    eventId,
    type,
    schemaVersion: 1,
    occurredAt: 0,
    aggregateId,
    causationId: null,
    correlationId: 'correlation-1',
    payload: {},
  }
}

function makeDispatcher(input: { bus: Bus; clock: Clock }) {
  return createDispatcher({ ...input, maxAttempts: 5 })
}

function append(outbox: MemoryOutbox, event: DomainEvent, component = 'patron'): void {
  outbox.append({ event, publisher: { module: 'lending', component } })
}

function appendTo(
  outbox: MemoryOutbox,
  event: DomainEvent,
  module: string,
  component = 'publisher',
): void {
  outbox.append({ event, publisher: { module, component } })
}

class CrashOnceOutbox implements OutboxStore {
  private inner: MemoryOutbox
  private crashed = false

  constructor(inner: MemoryOutbox) {
    this.inner = inner
  }

  append(row: OutboxEntry): OutboxRow {
    return this.inner.append(row)
  }

  due(now: number): OutboxRow[] {
    return this.inner.due(now)
  }

  markSent(eventId: string): void {
    if (!this.crashed) {
      this.crashed = true
      throw new Error('crash before markSent')
    }
    this.inner.markSent(eventId)
  }

  failed(
    eventId: string,
    handlerId: string,
    error: unknown,
    attempt: number,
    nextAttemptAt: number,
  ): void {
    this.inner.failed(eventId, handlerId, error, attempt, nextAttemptAt)
  }

  deadLetter(
    eventId: string,
    handlerId: string,
    error: unknown,
    attempt: number,
  ): void {
    this.inner.deadLetter(eventId, handlerId, error, attempt)
  }
}

class CrashOnFailedOutbox implements OutboxStore {
  private inner: MemoryOutbox
  private crashed = false

  constructor(inner: MemoryOutbox) {
    this.inner = inner
  }

  append(row: OutboxEntry): OutboxRow {
    return this.inner.append(row)
  }

  due(now: number): OutboxRow[] {
    return this.inner.due(now)
  }

  markSent(eventId: string): void {
    this.inner.markSent(eventId)
  }

  failed(
    eventId: string,
    handlerId: string,
    error: unknown,
    attempt: number,
    nextAttemptAt: number,
  ): void {
    if (!this.crashed) {
      this.crashed = true
      throw new Error('crash in failed')
    }
    this.inner.failed(eventId, handlerId, error, attempt, nextAttemptAt)
  }

  deadLetter(
    eventId: string,
    handlerId: string,
    error: unknown,
    attempt: number,
  ): void {
    this.inner.deadLetter(eventId, handlerId, error, attempt)
  }
}

class CounterStore implements SnapshotStore {
  private current = 0

  increment(): void {
    this.current += 1
  }

  value(): number {
    return this.current
  }

  snapshot(): unknown {
    return this.current
  }

  restore(state: unknown): void {
    this.current = state as number
  }
}

class ForgetOnceReceiptStore implements ReceiptStore {
  private inner: ReceiptStore
  private eventId: string
  private handlerId: string
  private forgotten = false

  constructor(inner: ReceiptStore, eventId: string, handlerId: string) {
    this.inner = inner
    this.eventId = eventId
    this.handlerId = handlerId
  }

  has(eventId: string, handlerId: string): boolean {
    if (
      !this.forgotten &&
      eventId === this.eventId &&
      handlerId === this.handlerId
    ) {
      this.forgotten = true
      return false
    }
    return this.inner.has(eventId, handlerId)
  }

  record(eventId: string, handlerId: string): void {
    this.inner.record(eventId, handlerId)
  }
}

test('dispatches events in append order and handlers in handlerId order', () => {
  const manifests: Record<string, Manifest> = {
    lending: {
      publishes: { patron: ['BookPlacedOnHold'] },
      handles: {},
    },
    book: {
      publishes: {},
      handles: { book: ['BookPlacedOnHold'] },
    },
    dailysheet: {
      publishes: {},
      handles: { dailysheet: ['BookPlacedOnHold'] },
    },
  }
  const lending = createMemoryModule(manifests.lending)
  const book = createMemoryModule(manifests.book)
  const dailysheet = createMemoryModule(manifests.dailysheet)
  const clock = new FakeClock()
  const bus = createBus({ modules: { lending, book, dailysheet } })
  const log: string[] = []

  bus.subscribe(
    {
      handlerId: 'b-book',
      module: 'book',
      component: 'book',
      type: 'BookPlacedOnHold',
    },
    (event) => log.push(`${event.eventId}:b-book`),
  )
  bus.subscribe(
    {
      handlerId: 'a-sheet',
      module: 'dailysheet',
      component: 'dailysheet',
      type: 'BookPlacedOnHold',
    },
    (event) => log.push(`${event.eventId}:a-sheet`),
  )
  bus.seal()

  const dispatcher = makeDispatcher({ bus, clock })

  append(lending.outbox, makeEvent('BookPlacedOnHold', 'first', 'aggregate-1'))
  append(lending.outbox, makeEvent('BookPlacedOnHold', 'second', 'aggregate-2'))

  assert.equal(dispatcher.dispatchOnce(), 4)
  assert.deepEqual(log, [
    'first:a-sheet',
    'first:b-book',
    'second:a-sheet',
    'second:b-book',
  ])
  assert.ok(lending.outbox.isSent('first'))
  assert.ok(lending.outbox.isSent('second'))
})

test('a repeat after a crash between commit and markSent runs no handler twice', () => {
  const manifests: Record<string, Manifest> = {
    lending: {
      publishes: { patron: ['BookPlacedOnHold'] },
      handles: {},
    },
    book: {
      publishes: {},
      handles: { book: ['BookPlacedOnHold'] },
    },
  }
  const lending = createMemoryModule(manifests.lending)
  const book = createMemoryModule(manifests.book)
  const clock = new FakeClock()
  const crashing = new CrashOnceOutbox(lending.outbox)
  const bus = createBus({
    modules: { lending: { ...lending, outbox: crashing }, book },
  })
  let runs = 0

  bus.subscribe(
    {
      handlerId: 'book-handler',
      module: 'book',
      component: 'book',
      type: 'BookPlacedOnHold',
    },
    () => {
      runs += 1
    },
  )
  bus.seal()

  const dispatcher = makeDispatcher({ bus, clock })

  append(lending.outbox, makeEvent('BookPlacedOnHold', 'event-1', 'aggregate-1'))

  assert.throws(
    () => dispatcher.dispatchOnce(),
    (error: unknown) => error instanceof Error && error.message.includes('crash'),
  )
  assert.equal(runs, 1)
  assert.ok(book.receipts.has('event-1', 'book-handler'))
  assert.equal(lending.outbox.isSent('event-1'), false)

  assert.equal(dispatcher.dispatchOnce(), 0)
  assert.equal(runs, 1)
  assert.ok(lending.outbox.isSent('event-1'))
})

test('a crash in failed() between handlers reruns only the handler without a receipt', () => {
  const m1 = createMemoryModule({
    publishes: { publisher: ['BookPlacedOnHold'] },
    handles: { h1: ['BookPlacedOnHold'] },
  })
  const m2 = createMemoryModule({
    publishes: {},
    handles: { h2: ['BookPlacedOnHold'] },
  })
  const crashing = new CrashOnFailedOutbox(m1.outbox)
  const clock = new FakeClock()
  const bus = createBus({ modules: { m1: { ...m1, outbox: crashing }, m2 } })
  let h1Runs = 0
  let h2Runs = 0
  let h1Effects = 0
  let h2Effects = 0
  let h2Fails = true

  bus.subscribe(
    { handlerId: 'h1', module: 'm1', component: 'h1', type: 'BookPlacedOnHold' },
    () => {
      h1Runs += 1
      h1Effects += 1
    },
  )
  bus.subscribe(
    { handlerId: 'h2', module: 'm2', component: 'h2', type: 'BookPlacedOnHold' },
    () => {
      h2Runs += 1
      if (h2Fails) {
        h2Fails = false
        throw new Error('h2 failed before any effect')
      }
      h2Effects += 1
    },
  )
  bus.seal()

  const dispatcher = makeDispatcher({ bus, clock })
  appendTo(
    m1.outbox,
    makeEvent('BookPlacedOnHold', 'event-1', 'aggregate-1'),
    'm1',
  )

  assert.throws(
    () => dispatcher.dispatchOnce(),
    (error: unknown) => error instanceof Error && error.message.includes('crash'),
  )
  assert.equal(h1Runs, 1)
  assert.equal(h2Runs, 1)
  assert.equal(h1Effects, 1)
  assert.equal(h2Effects, 0)
  assert.ok(m1.receipts.has('event-1', 'h1'))
  assert.equal(m2.receipts.has('event-1', 'h2'), false)
  assert.equal(m1.outbox.isSent('event-1'), false)

  assert.equal(dispatcher.dispatchOnce(), 1)
  assert.equal(h1Runs, 1)
  assert.equal(h2Runs, 2)
  assert.equal(h1Effects, 1)
  assert.equal(h2Effects, 1)
  assert.ok(m2.receipts.has('event-1', 'h2'))
  assert.ok(m1.outbox.isSent('event-1'))
})

test('a crash in failed() before a handler commit rolls its effect back', () => {
  const counter = new CounterStore()
  const m1 = createMemoryModule({
    publishes: { publisher: ['BookPlacedOnHold'] },
    handles: { h1: ['BookPlacedOnHold'] },
  })
  const m2 = createMemoryModule({
    publishes: {},
    handles: { h2: ['BookPlacedOnHold'] },
  })
  const m2Transaction = createTransaction(counter, m2.outbox, m2.receipts)
  const crashing = new CrashOnFailedOutbox(m1.outbox)
  const clock = new FakeClock()
  const bus = createBus({
    modules: {
      m1: { ...m1, outbox: crashing },
      m2: { ...m2, transaction: m2Transaction },
    },
  })
  let h1Runs = 0
  let h2Runs = 0
  let h2Fails = true

  bus.subscribe(
    { handlerId: 'h1', module: 'm1', component: 'h1', type: 'BookPlacedOnHold' },
    () => {
      h1Runs += 1
    },
  )
  bus.subscribe(
    { handlerId: 'h2', module: 'm2', component: 'h2', type: 'BookPlacedOnHold' },
    () => {
      h2Runs += 1
      counter.increment()
      if (h2Fails) {
        h2Fails = false
        throw new Error('h2 failed before commit')
      }
    },
  )
  bus.seal()

  const dispatcher = makeDispatcher({ bus, clock })
  appendTo(
    m1.outbox,
    makeEvent('BookPlacedOnHold', 'event-1', 'aggregate-1'),
    'm1',
  )

  assert.throws(
    () => dispatcher.dispatchOnce(),
    (error: unknown) => error instanceof Error && error.message.includes('crash'),
  )
  assert.equal(h1Runs, 1)
  assert.equal(h2Runs, 1)
  assert.equal(counter.value(), 0)
  assert.ok(m1.receipts.has('event-1', 'h1'))
  assert.equal(m2.receipts.has('event-1', 'h2'), false)
  assert.equal(m1.outbox.isSent('event-1'), false)

  assert.equal(dispatcher.dispatchOnce(), 1)
  assert.equal(h1Runs, 1)
  assert.equal(h2Runs, 2)
  assert.equal(counter.value(), 1)
  assert.ok(m2.receipts.has('event-1', 'h2'))
  assert.ok(m1.outbox.isSent('event-1'))
})

test('a handler that throws twice succeeds on the third due attempt', () => {
  const manifests: Record<string, Manifest> = {
    lending: {
      publishes: { patron: ['BookPlacedOnHold'] },
      handles: {},
    },
    book: {
      publishes: {},
      handles: { book: ['BookPlacedOnHold'] },
    },
  }
  const lending = createMemoryModule(manifests.lending)
  const book = createMemoryModule(manifests.book)
  const clock = new FakeClock()
  const bus = createBus({ modules: { lending, book } })
  let calls = 0

  bus.subscribe(
    {
      handlerId: 'flaky',
      module: 'book',
      component: 'book',
      type: 'BookPlacedOnHold',
    },
    () => {
      calls += 1
      if (calls < 3) throw new Error('temporary failure')
    },
  )
  bus.seal()

  const dispatcher = makeDispatcher({ bus, clock })

  append(lending.outbox, makeEvent('BookPlacedOnHold', 'event-1', 'aggregate-1'))

  assert.equal(dispatcher.dispatchOnce(), 1)
  assert.equal(calls, 1)
  assert.equal(lending.outbox.attempts('event-1', 'flaky'), 1)
  assert.equal(lending.outbox.nextAttempt('event-1', 'flaky'), 100)

  assert.equal(dispatcher.dispatchOnce(), 0)
  assert.equal(calls, 1)

  clock.advance(99)
  assert.equal(dispatcher.dispatchOnce(), 0)
  assert.equal(calls, 1)

  clock.advance(1)
  assert.equal(dispatcher.dispatchOnce(), 1)
  assert.equal(calls, 2)
  assert.equal(lending.outbox.attempts('event-1', 'flaky'), 2)
  assert.equal(lending.outbox.nextAttempt('event-1', 'flaky'), 300)

  assert.equal(dispatcher.dispatchOnce(), 0)
  clock.advance(199)
  assert.equal(dispatcher.dispatchOnce(), 0)
  assert.equal(calls, 2)

  clock.advance(1)
  assert.equal(dispatcher.dispatchOnce(), 1)
  assert.equal(calls, 3)
  assert.ok(book.receipts.has('event-1', 'flaky'))
  assert.ok(lending.outbox.isSent('event-1'))
})

test('only the failing handler is retried while the successful handler keeps its receipt', () => {
  const m1 = createMemoryModule({
    publishes: { publisher: ['BookPlacedOnHold'] },
    handles: { h1: ['BookPlacedOnHold'] },
  })
  const m2 = createMemoryModule({
    publishes: {},
    handles: { h2: ['BookPlacedOnHold'] },
  })
  const clock = new FakeClock()
  const bus = createBus({ modules: { m1, m2 } })
  let h1Runs = 0
  let h2Runs = 0
  let h2Effects = 0
  let h2Fails = 2

  bus.subscribe(
    { handlerId: 'h1', module: 'm1', component: 'h1', type: 'BookPlacedOnHold' },
    () => {
      h1Runs += 1
    },
  )
  bus.subscribe(
    { handlerId: 'h2', module: 'm2', component: 'h2', type: 'BookPlacedOnHold' },
    () => {
      h2Runs += 1
      if (h2Fails > 0) {
        h2Fails -= 1
        throw new Error('h2 temporary failure')
      }
      h2Effects += 1
    },
  )
  bus.seal()

  const dispatcher = makeDispatcher({ bus, clock })
  appendTo(
    m1.outbox,
    makeEvent('BookPlacedOnHold', 'event-1', 'aggregate-1'),
    'm1',
  )

  assert.equal(dispatcher.dispatchOnce(), 2)
  assert.equal(h1Runs, 1)
  assert.equal(h2Runs, 1)
  assert.equal(m1.outbox.attempts('event-1', 'h2'), 1)
  const afterFirst = m1.outbox.stored()[0]
  assert.ok(afterFirst !== undefined)
  assert.deepEqual(afterFirst.attempts, { h2: 1 })

  clock.advance(100)
  assert.equal(dispatcher.dispatchOnce(), 1)
  assert.equal(h1Runs, 1)
  assert.equal(h2Runs, 2)
  assert.equal(m1.outbox.attempts('event-1', 'h2'), 2)
  const afterSecond = m1.outbox.stored()[0]
  assert.ok(afterSecond !== undefined)
  assert.deepEqual(afterSecond.attempts, { h2: 2 })

  clock.advance(200)
  assert.equal(dispatcher.dispatchOnce(), 1)
  assert.equal(h1Runs, 1)
  assert.equal(h2Runs, 3)
  assert.equal(h2Effects, 1)
  assert.ok(m1.receipts.has('event-1', 'h1'))
  assert.ok(m2.receipts.has('event-1', 'h2'))
  assert.ok(m1.outbox.isSent('event-1'))
})

test('with maxAttempts 2 the failing handler is dead-lettered and the other receipt stays', () => {
  const m1 = createMemoryModule({
    publishes: { publisher: ['BookPlacedOnHold'] },
    handles: { h1: ['BookPlacedOnHold'] },
  })
  const m2 = createMemoryModule({
    publishes: {},
    handles: { h2: ['BookPlacedOnHold'] },
  })
  const clock = new FakeClock()
  const bus = createBus({ modules: { m1, m2 } })
  let h1Runs = 0
  let h2Runs = 0

  bus.subscribe(
    { handlerId: 'h1', module: 'm1', component: 'h1', type: 'BookPlacedOnHold' },
    () => {
      h1Runs += 1
    },
  )
  bus.subscribe(
    { handlerId: 'h2', module: 'm2', component: 'h2', type: 'BookPlacedOnHold' },
    () => {
      h2Runs += 1
      throw new Error('h2 permanent failure')
    },
  )
  bus.seal()

  const dispatcher = createDispatcher({ bus, clock, maxAttempts: 2 })
  appendTo(
    m1.outbox,
    makeEvent('BookPlacedOnHold', 'event-1', 'aggregate-1'),
    'm1',
  )

  assert.equal(dispatcher.dispatchOnce(), 2)
  assert.equal(h1Runs, 1)
  assert.equal(h2Runs, 1)
  assert.equal(m1.outbox.attempts('event-1', 'h2'), 1)
  assert.ok(m1.receipts.has('event-1', 'h1'))

  clock.advance(100)
  assert.equal(dispatcher.dispatchOnce(), 1)
  assert.equal(h1Runs, 1)
  assert.equal(h2Runs, 2)
  assert.ok(m1.outbox.isDeadLettered('event-1', 'h2'))
  assert.equal(m1.outbox.attempts('event-1', 'h2'), 2)
  assert.ok(m1.receipts.has('event-1', 'h1'))
  assert.equal(m2.receipts.has('event-1', 'h2'), false)
  assert.equal(m1.outbox.isSent('event-1'), false)
  assert.ok(m1.outbox.isAggregateHeld('m1', 'aggregate-1'))

  clock.advance(100000)
  assert.equal(dispatcher.dispatchOnce(), 0)
})

test('dead letters after five attempts, holding the aggregate but not the module', () => {
  const manifests: Record<string, Manifest> = {
    lending: {
      publishes: { patron: ['BookPlacedOnHold'] },
      handles: {},
    },
    book: {
      publishes: {},
      handles: { book: ['BookPlacedOnHold'] },
    },
  }
  const lending = createMemoryModule(manifests.lending)
  const book = createMemoryModule(manifests.book)
  const clock = new FakeClock()
  const bus = createBus({ modules: { lending, book } })
  const delivered: string[] = []

  bus.subscribe(
    {
      handlerId: 'book-handler',
      module: 'book',
      component: 'book',
      type: 'BookPlacedOnHold',
    },
    (event) => {
      if (event.aggregateId === 'aggregate-a') throw new Error('permanent failure')
      delivered.push(event.eventId)
    },
  )
  bus.seal()

  const dispatcher = makeDispatcher({ bus, clock })

  append(lending.outbox, makeEvent('BookPlacedOnHold', 'a-1', 'aggregate-a'))
  append(lending.outbox, makeEvent('BookPlacedOnHold', 'a-2', 'aggregate-a'))
  append(lending.outbox, makeEvent('BookPlacedOnHold', 'b-1', 'aggregate-b'))

  // Review fix: a-2 never runs while a-1 waits (ordering per aggregate), so each pass runs a-1
  // only, plus b-1 in the first. The worker's version expected a-2 to be tried alongside a-1.
  assert.equal(dispatcher.dispatchOnce(), 2)
  assert.deepEqual(delivered, ['b-1'])

  clock.advance(100)
  assert.equal(dispatcher.dispatchOnce(), 1)
  clock.advance(200)
  assert.equal(dispatcher.dispatchOnce(), 1)
  clock.advance(400)
  assert.equal(dispatcher.dispatchOnce(), 1)
  clock.advance(800)
  assert.equal(dispatcher.dispatchOnce(), 1)

  assert.ok(lending.outbox.isDeadLettered('a-1', 'book-handler'))
  assert.ok(lending.outbox.isAggregateHeld('lending', 'aggregate-a'))
  assert.equal(lending.outbox.attempts('a-1', 'book-handler'), 5)
  assert.equal(lending.outbox.attempts('a-2', 'book-handler'), 0)
  assert.equal(lending.outbox.isSent('a-2'), false)
  assert.equal(lending.outbox.isSent('b-1'), true)

  clock.advance(100000)
  assert.equal(dispatcher.dispatchOnce(), 0)
  assert.deepEqual(delivered, ['b-1'])
  assert.equal(lending.outbox.isSent('a-2'), false)

  append(lending.outbox, makeEvent('BookPlacedOnHold', 'b-2', 'aggregate-b'))
  assert.equal(dispatcher.dispatchOnce(), 1)
  assert.deepEqual(delivered, ['b-1', 'b-2'])
  assert.ok(lending.outbox.isSent('b-2'))
  assert.equal(lending.outbox.isSent('a-2'), false)
  assert.equal(lending.outbox.attempts('a-2', 'book-handler'), 0)
})

test('a handler-published event waits a pass and rolls back with the receipt', () => {
  const manifests: Record<string, Manifest> = {
    lending: {
      publishes: {
        patron: ['BookPlacedOnHold'],
        book: ['BookDuplicateHoldFound'],
      },
      handles: {
        book: ['BookPlacedOnHold'],
        patron: ['BookDuplicateHoldFound'],
      },
    },
  }
  const lending = createMemoryModule(manifests.lending)
  const clock = new FakeClock()
  const bus = createBus({ modules: { lending } })
  const publishFollowed = bus.publisherFor('lending', 'book')
  const log: string[] = []

  bus.subscribe(
    {
      handlerId: 'book-handler',
      module: 'lending',
      component: 'book',
      type: 'BookPlacedOnHold',
    },
    (event) => {
      publishFollowed(
        makeEvent('BookDuplicateHoldFound', 'followed', event.aggregateId),
      )
      log.push(`book:${event.eventId}`)
    },
  )
  bus.subscribe(
    {
      handlerId: 'patron-handler',
      module: 'lending',
      component: 'patron',
      type: 'BookDuplicateHoldFound',
    },
    (event) => log.push(`patron:${event.eventId}`),
  )
  bus.seal()

  const dispatcher = makeDispatcher({ bus, clock })

  append(lending.outbox, makeEvent('BookPlacedOnHold', 'placed', 'aggregate-1'))

  assert.equal(dispatcher.dispatchOnce(), 1)
  assert.deepEqual(log, ['book:placed'])
  assert.ok(lending.outbox.isSent('placed'))
  assert.ok(lending.receipts.has('placed', 'book-handler'))
  assert.equal(lending.outbox.stored().length, 2)
  assert.equal(lending.outbox.isSent('followed'), false)

  assert.equal(dispatcher.dispatchOnce(), 1)
  assert.deepEqual(log, ['book:placed', 'patron:followed'])
  assert.ok(lending.outbox.isSent('followed'))
  assert.ok(lending.receipts.has('followed', 'patron-handler'))

  const rolledBack = createMemoryModule(manifests.lending)
  const throwingBus = createBus({ modules: { lending: rolledBack } })
  const publishLost = throwingBus.publisherFor('lending', 'book')

  throwingBus.subscribe(
    {
      handlerId: 'book-handler',
      module: 'lending',
      component: 'book',
      type: 'BookPlacedOnHold',
    },
    () => {
      publishLost(makeEvent('BookDuplicateHoldFound', 'lost', 'aggregate-2'))
      throw new Error('handler failed after publishing')
    },
  )
  throwingBus.subscribe(
    {
      handlerId: 'patron-handler',
      module: 'lending',
      component: 'patron',
      type: 'BookDuplicateHoldFound',
    },
    () => {},
  )
  throwingBus.seal()

  const throwingDispatcher = makeDispatcher({ bus: throwingBus, clock })

  append(rolledBack.outbox, makeEvent('BookPlacedOnHold', 'placed-2', 'aggregate-2'))

  assert.equal(throwingDispatcher.dispatchOnce(), 1)
  assert.equal(rolledBack.outbox.stored().length, 1)
  const rolledBackRow = rolledBack.outbox.stored()[0]
  assert.ok(rolledBackRow !== undefined)
  assert.equal(rolledBackRow.event.eventId, 'placed-2')
  assert.equal(rolledBack.receipts.has('placed-2', 'book-handler'), false)
  assert.equal(rolledBack.outbox.attempts('placed-2', 'book-handler'), 1)
})

test('an event a handler publishes is not dispatched in the same pass', () => {
  const a = createMemoryModule({
    publishes: { source: ['PlacedOnHold'] },
    handles: {},
  })
  const z = createMemoryModule({
    publishes: { z: ['Followed'] },
    handles: { za: ['PlacedOnHold'], zb: ['Followed'] },
  })
  const clock = new FakeClock()
  const bus = createBus({ modules: { a, z } })
  const publishFollowed = bus.publisherFor('z', 'z')
  const seen: string[] = []

  bus.subscribe(
    { handlerId: 'za', module: 'z', component: 'za', type: 'PlacedOnHold' },
    (event) => {
      publishFollowed(makeEvent('Followed', 'followed', event.aggregateId))
    },
  )
  bus.subscribe(
    { handlerId: 'zb', module: 'z', component: 'zb', type: 'Followed' },
    (event) => {
      seen.push(event.eventId)
    },
  )
  bus.seal()

  const dispatcher = makeDispatcher({ bus, clock })
  appendTo(
    a.outbox,
    makeEvent('PlacedOnHold', 'placed', 'aggregate-1'),
    'a',
    'source',
  )

  assert.equal(dispatcher.dispatchOnce(), 1)
  assert.deepEqual(seen, [])
  assert.ok(a.outbox.isSent('placed'))
  assert.equal(z.outbox.isSent('followed'), false)

  assert.equal(dispatcher.dispatchOnce(), 1)
  assert.deepEqual(seen, ['followed'])
  assert.ok(z.outbox.isSent('followed'))
})

test('modules run in name order with FIFO within each module', () => {
  const m1 = createMemoryModule({
    publishes: { publisher: ['Event'] },
    handles: { recorder: ['Event'] },
  })
  const m2 = createMemoryModule({
    publishes: { publisher: ['Event'] },
    handles: {},
  })
  const clock = new FakeClock()
  // Review fix (re-review S4b): m2 is inserted first, so only sorting by name puts m1 first.
  const bus = createBus({ modules: { m2, m1 } })
  const seen: string[] = []

  bus.subscribe(
    { handlerId: 'recorder', module: 'm1', component: 'recorder', type: 'Event' },
    (event) => {
      seen.push(event.eventId)
    },
  )
  bus.seal()

  const dispatcher = makeDispatcher({ bus, clock })
  appendTo(m2.outbox, makeEvent('Event', 'm2-row1', 'm2-a1'), 'm2')
  appendTo(m2.outbox, makeEvent('Event', 'm2-row2', 'm2-a2'), 'm2')
  appendTo(m1.outbox, makeEvent('Event', 'm1-row1', 'm1-a1'), 'm1')
  appendTo(m1.outbox, makeEvent('Event', 'm1-row2', 'm1-a2'), 'm1')

  assert.equal(dispatcher.dispatchOnce(), 4)
  assert.deepEqual(seen, ['m1-row1', 'm1-row2', 'm2-row1', 'm2-row2'])
  for (const eventId of ['m1-row1', 'm1-row2']) {
    assert.ok(m1.outbox.isSent(eventId))
  }
  for (const eventId of ['m2-row1', 'm2-row2']) {
    assert.ok(m2.outbox.isSent(eventId))
  }
})

test('a row with no subscribed handlers is marked sent without a run', () => {
  const manifests: Record<string, Manifest> = {
    lending: {
      publishes: { patron: ['PatronCreated'] },
      handles: {},
    },
  }
  const lending = createMemoryModule(manifests.lending)
  const clock = new FakeClock()
  const bus = createBus({ modules: { lending } })
  bus.seal()
  const dispatcher = makeDispatcher({ bus, clock })

  append(lending.outbox, makeEvent('PatronCreated', 'event-1', 'aggregate-1'))

  assert.equal(dispatcher.dispatchOnce(), 0)
  assert.ok(lending.outbox.isSent('event-1'))
})

// Review addition: ordering is per publishing aggregate. A row waiting for its retry must hold the
// later rows of the same aggregate (in the same pass and in later ones), not another aggregate's.
test('a row waiting for a retry holds later rows of its aggregate only', () => {
  const manifests: Record<string, Manifest> = {
    lending: {
      publishes: { patron: ['BookPlacedOnHold'] },
      handles: {},
    },
    book: {
      publishes: {},
      handles: { book: ['BookPlacedOnHold'] },
    },
  }
  const lending = createMemoryModule(manifests.lending)
  const book = createMemoryModule(manifests.book)
  const clock = new FakeClock()
  const bus = createBus({ modules: { lending, book } })
  const seen: string[] = []
  let failedOnce = false
  bus.subscribe(
    { handlerId: 'book-holds', module: 'book', component: 'book', type: 'BookPlacedOnHold' },
    (event) => {
      if (event.eventId === 'a-1' && !failedOnce) {
        failedOnce = true
        throw new Error('temporary failure')
      }
      seen.push(event.eventId)
    },
  )
  bus.seal()
  const dispatcher = makeDispatcher({ bus, clock })
  append(lending.outbox, makeEvent('BookPlacedOnHold', 'a-1', 'aggregate-a'))
  append(lending.outbox, makeEvent('BookPlacedOnHold', 'a-2', 'aggregate-a'))
  append(lending.outbox, makeEvent('BookPlacedOnHold', 'b-1', 'aggregate-b'))

  dispatcher.dispatchOnce()
  assert.deepEqual(seen, ['b-1'], 'a-2 must not overtake a-1 in the same pass')
  clock.advance(50)
  dispatcher.dispatchOnce()
  assert.deepEqual(seen, ['b-1'], 'a-2 must not overtake a-1 while a-1 waits')
  clock.advance(50)
  dispatcher.dispatchOnce()
  assert.deepEqual(seen, ['b-1', 'a-1', 'a-2'])
})

// Lead review: a DuplicateReceiptError for another (event, handler) pair, raised by the handler
// itself, is an ordinary failure, not a delivery.
test('a handler raising a DuplicateReceiptError for another pair is a failure', () => {
  const lending = createMemoryModule({
    publishes: { patron: ['PatronCreated'] },
    handles: { patron: ['PatronCreated'] },
  })
  const clock = new FakeClock()
  const bus = createBus({ modules: { lending } })
  bus.subscribe(
    { handlerId: 'h1', module: 'lending', component: 'patron', type: 'PatronCreated' },
    () => {
      throw new DuplicateReceiptError('other-event', 'h1')
    },
  )
  bus.seal()
  const dispatcher = makeDispatcher({ bus, clock })

  append(lending.outbox, makeEvent('PatronCreated', 'event-1', 'aggregate-1'))

  assert.equal(dispatcher.dispatchOnce(), 1)
  assert.equal(lending.outbox.isSent('event-1'), false)
  assert.equal(lending.outbox.attempts('event-1', 'h1'), 1)
  assert.equal(lending.receipts.has('event-1', 'h1'), false)
})

test('a receipt whose has() missed once still delivers once and marks the row sent', () => {
  const manifest: Manifest = {
    publishes: { publisher: ['PatronCreated'] },
    handles: { recorder: ['PatronCreated'] },
  }
  const outbox = new MemoryOutbox()
  const receipts = new MemoryReceiptStore()
  const counter = new CounterStore()
  const transaction = createTransaction(counter, outbox, receipts)
  const event = makeEvent('PatronCreated', 'event-1', 'aggregate-1')

  outbox.append({ event, publisher: { module: 'm', component: 'publisher' } })
  transaction(() => {
    counter.increment()
    receipts.record('event-1', 'recorder')
  })

  assert.equal(counter.value(), 1)
  assert.ok(receipts.has('event-1', 'recorder'))
  assert.equal(outbox.isSent('event-1'), false)

  const forgetting = new ForgetOnceReceiptStore(receipts, 'event-1', 'recorder')
  const clock = new FakeClock()
  const bus = createBus({
    modules: {
      m: { manifest, outbox, receipts: forgetting, transaction },
    },
  })
  let runs = 0

  bus.subscribe(
    { handlerId: 'recorder', module: 'm', component: 'recorder', type: 'PatronCreated' },
    () => {
      runs += 1
      counter.increment()
    },
  )
  bus.seal()

  const dispatcher = makeDispatcher({ bus, clock })
  assert.equal(dispatcher.dispatchOnce(), 1)
  assert.equal(runs, 1)
  assert.equal(counter.value(), 1)
  const sentRow = outbox.stored()[0]
  assert.ok(sentRow !== undefined)
  assert.deepEqual(sentRow.attempts, {})
  assert.ok(outbox.isSent('event-1'))
  assert.ok(receipts.has('event-1', 'recorder'))
})

// Review R5: the flow tests show the recorder working on the happy path only. These are the
// dispatcher's own rules: a delivery is recorded before its handler runs, a retried delivery is
// recorded again, and a delivery the receipt skips or an event no handler takes records nothing.
test('G5: the dispatcher records a delivery before its handler, again on a retry, and nothing for a held receipt or an unhandled event', () => {
  const manifests: Record<string, Manifest> = {
    lending: {
      publishes: { patron: ['BookPlacedOnHold', 'PatronCreated'] },
      handles: {},
    },
    book: {
      publishes: {},
      handles: { book: ['BookPlacedOnHold'] },
    },
  }
  const lending = createMemoryModule(manifests.lending)
  const book = createMemoryModule(manifests.book)
  const clock = new FakeClock()
  const bus = createBus({ modules: { lending, book } })
  const seen: string[] = []
  let calls = 0

  bus.subscribe(
    {
      handlerId: 'flaky',
      module: 'book',
      component: 'book',
      type: 'BookPlacedOnHold',
    },
    (event) => {
      calls += 1
      seen.push(`handler ${event.eventId}`)
      if (calls === 1) throw new Error('temporary failure')
    },
  )
  bus.seal()

  const recorder: FlowRecorder = {
    record(message) {
      seen.push(`${message.sender} ${message.receiver} ${message.kind} ${message.name} ${message.publication}`)
    },
  }
  const dispatcher = createDispatcher({ bus, clock, maxAttempts: 5, recorder })

  append(lending.outbox, makeEvent('BookPlacedOnHold', 'event-1', 'aggregate-1'))
  append(lending.outbox, makeEvent('PatronCreated', 'event-2', 'aggregate-2'))
  append(lending.outbox, makeEvent('BookPlacedOnHold', 'event-3', 'aggregate-3'))
  // event-3 was delivered before a crash: its receipt exists, so the delivery is skipped.
  book.receipts.record('event-3', 'flaky')

  assert.equal(dispatcher.dispatchOnce(), 1)
  clock.advance(100)
  assert.equal(dispatcher.dispatchOnce(), 1)

  assert.deepEqual(seen, [
    'patron book event BookPlacedOnHold event-1',
    'handler event-1',
    'patron book event BookPlacedOnHold event-1',
    'handler event-1',
  ])
  assert.ok(lending.outbox.isSent('event-2'))
  assert.ok(lending.outbox.isSent('event-3'))
})
