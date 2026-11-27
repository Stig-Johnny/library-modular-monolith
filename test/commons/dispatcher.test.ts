import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createBus,
  createDispatcher,
  DuplicateReceiptError,
  type Bus,
  type Clock,
  type DomainEvent,
  type Manifest,
  type OutboxEntry,
  type OutboxRow,
  type OutboxStore,
} from '../../src/commons/index.ts'
import {
  createMemoryModule,
  FakeClock,
  MemoryOutbox,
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
  assert.equal(rolledBack.outbox.stored()[0].event.eventId, 'placed-2')
  assert.equal(rolledBack.receipts.has('placed-2', 'book-handler'), false)
  assert.equal(rolledBack.outbox.attempts('placed-2', 'book-handler'), 1)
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
