import assert from 'node:assert/strict'
import test from 'node:test'

import { bookIdOf, type BookId } from '../../src/catalogue/index.ts'
import {
  AggregateRootIsStale,
  createBus,
  createDispatcher,
  libraryBranchIdOf,
  MalformedEvent,
  newEvent,
  type Bus,
} from '../../src/commons/index.ts'
import { createLending, openLending } from '../../src/lending/index.ts'
import { createBookQueries } from '../../src/lending/book/index.ts'
import { placeOnHold } from '../../src/lending/book/domain/book.ts'
import { createBooks } from '../../src/lending/book/infrastructure/books.ts'
import { patronIdOf, type PatronId } from '../../src/lending/patron/index.ts'
import { FakeClock } from '../support/memory.ts'

type LendingDatabase = ReturnType<typeof openLending>

// Test scaffolding until J06-D (dailysheet) adds its handlers.
const PENDING_HANDLES = [
  { component: 'dailysheet', type: 'BookPlacedOnHold' },
  { component: 'dailysheet', type: 'BookHoldCanceled' },
  { component: 'dailysheet', type: 'BookCheckedOut' },
  { component: 'dailysheet', type: 'BookReturned' },
  { component: 'dailysheet', type: 'BookHoldExpired' },
  { component: 'dailysheet', type: 'OverdueCheckoutRegistered' },
] as const

function registerPendingHandlers(bus: Bus): void {
  for (const entry of PENDING_HANDLES) {
    bus.subscribe(
      {
        handlerId: `test-scaffold.${entry.component}.${entry.type}`,
        module: 'lending',
        component: entry.component,
        type: entry.type,
      },
      () => {},
    )
  }
}

function createApp(): {
  opened: LendingDatabase
  bus: Bus
  clock: FakeClock
} {
  const opened = openLending(':memory:')
  const clock = new FakeClock(1000)
  let next = 0
  const ids = {
    next(): string {
      next += 1
      return 'id-' + next
    },
  }
  const bus = createBus({ modules: { lending: opened.ports } })
  createLending({ lending: opened, bus, clock, ids })
  registerPendingHandlers(bus)
  bus.seal()
  return { opened, bus, clock }
}

function bookId(input: string): BookId {
  const parsed = bookIdOf(input)
  assert.ok(parsed.ok)
  return parsed.value
}

function patronId(input: string): PatronId {
  const parsed = patronIdOf(input)
  assert.ok(parsed.ok)
  return parsed.value
}

function deliverBook(
  bus: Bus,
  type: string,
  payload: Record<string, unknown>,
  eventId: string,
): void {
  const handlers = bus
    .handlersFor(type)
    .filter((handler) => handler.module === 'lending' && handler.component === 'book')
  const handler = handlers[0]
  assert.ok(handler)
  handler.handler(
    newEvent({
      type,
      aggregateId: typeof payload['bookId'] === 'string' ? payload['bookId'] : '',
      payload,
      eventId,
      occurredAt: 1000,
      correlationId: 'correlation-' + eventId,
      causationId: null,
    }),
  )
}

function addBook(
  bus: Bus,
  id = 'book-1',
  bookType = 'Circulating',
  libraryBranchId = 'branch-1',
): void {
  deliverBook(
    bus,
    'BookInstanceAddedToCatalogue',
    { bookId: id, bookType, libraryBranchId },
    'added-' + id,
  )
}

function placeHold(
  bus: Bus,
  patronId: string,
  till: number | null = 5000,
  id = 'book-1',
): void {
  deliverBook(
    bus,
    'BookPlacedOnHold',
    { bookId: id, patronId, till },
    'hold-' + patronId + '-' + id,
  )
}

test('S3: BookInstanceAddedToCatalogue stores an available copy at the event branch', () => {
  const { opened, bus } = createApp()
  addBook(bus, 'book-1', 'Restricted', 'branch-2')

  const book = createBooks(opened.book).find(bookId('book-1'))
  assert.ok(book)
  assert.equal(book.state, 'Available')
  assert.equal(book.bookType, 'Restricted')
  assert.equal(book.libraryBranchId, 'branch-2')
  assert.equal(book.version, 0)
  assert.deepEqual(
    createBookQueries(opened.book).findAvailableBook(bookId('book-1')),
    {
      bookId: 'book-1',
      bookType: 'Restricted',
      libraryBranchId: 'branch-2',
    },
  )
  opened.close()
})

test('S16: BookPlacedOnHold puts an available copy on hold until the event till', () => {
  const { opened, bus } = createApp()
  addBook(bus)
  placeHold(bus, 'patron-A', 5000)

  const book = createBooks(opened.book).find(bookId('book-1'))
  assert.ok(book)
  assert.ok(book.state === 'OnHold')
  assert.equal(book.version, 1)
  assert.equal(book.byPatron, 'patron-A')
  assert.equal(book.till, 5000)
  assert.deepEqual(
    createBookQueries(opened.book).findBookOnHold(bookId('book-1'), patronId('patron-A')),
    {
      bookId: 'book-1',
      bookType: 'Circulating',
      libraryBranchId: 'branch-1',
    },
  )
  opened.close()
})

test('S17/F2: BookHoldCanceled releases the book only when the holder cancels', () => {
  const { opened, bus } = createApp()
  addBook(bus)
  placeHold(bus, 'patron-A')

  deliverBook(
    bus,
    'BookHoldCanceled',
    { bookId: 'book-1', patronId: 'patron-B' },
    'cancel-B',
  )
  let book = createBooks(opened.book).find(bookId('book-1'))
  assert.ok(book)
  assert.ok(book.state === 'OnHold')
  assert.equal(book.version, 1)
  assert.equal(book.byPatron, 'patron-A')

  deliverBook(
    bus,
    'BookHoldCanceled',
    { bookId: 'book-1', patronId: 'patron-A' },
    'cancel-A',
  )
  book = createBooks(opened.book).find(bookId('book-1'))
  assert.ok(book)
  assert.equal(book.state, 'Available')
  assert.equal(book.version, 2)
  opened.close()
})

test('S17/F2: BookHoldExpired releases the book only when the holder expires', () => {
  const { opened, bus } = createApp()
  addBook(bus)
  placeHold(bus, 'patron-A')

  deliverBook(
    bus,
    'BookHoldExpired',
    { bookId: 'book-1', patronId: 'patron-B' },
    'expire-B',
  )
  let book = createBooks(opened.book).find(bookId('book-1'))
  assert.ok(book)
  assert.ok(book.state === 'OnHold')
  assert.equal(book.version, 1)
  assert.equal(book.byPatron, 'patron-A')

  deliverBook(
    bus,
    'BookHoldExpired',
    { bookId: 'book-1', patronId: 'patron-A' },
    'expire-A',
  )
  book = createBooks(opened.book).find(bookId('book-1'))
  assert.ok(book)
  assert.equal(book.state, 'Available')
  assert.equal(book.version, 2)
  opened.close()
})

test('S17/F2: BookCheckedOut and BookReturned follow only the holding patron', () => {
  const { opened, bus } = createApp()
  addBook(bus)
  placeHold(bus, 'patron-A')

  deliverBook(
    bus,
    'BookCheckedOut',
    { bookId: 'book-1', patronId: 'patron-B' },
    'checkout-B',
  )
  let book = createBooks(opened.book).find(bookId('book-1'))
  assert.ok(book)
  assert.ok(book.state === 'OnHold')
  assert.equal(book.version, 1)
  assert.equal(book.byPatron, 'patron-A')

  deliverBook(
    bus,
    'BookReturned',
    { bookId: 'book-1', patronId: 'patron-A' },
    'return-OnHold',
  )
  book = createBooks(opened.book).find(bookId('book-1'))
  assert.ok(book)
  assert.ok(book.state === 'OnHold')
  assert.equal(book.version, 1)

  deliverBook(
    bus,
    'BookCheckedOut',
    { bookId: 'book-1', patronId: 'patron-A' },
    'checkout-A',
  )
  book = createBooks(opened.book).find(bookId('book-1'))
  assert.ok(book)
  assert.ok(book.state === 'CheckedOut')
  assert.equal(book.version, 2)
  assert.equal(book.byPatron, 'patron-A')

  deliverBook(
    bus,
    'BookReturned',
    { bookId: 'book-1', patronId: 'patron-A' },
    'return-A',
  )
  book = createBooks(opened.book).find(bookId('book-1'))
  assert.ok(book)
  assert.equal(book.state, 'Available')
  assert.equal(book.version, 3)
  opened.close()
})

test('S18: a redelivered BookPlacedOnHold publishes BookDuplicateHoldFound exactly once', () => {
  const { opened, bus, clock } = createApp()
  addBook(bus)
  placeHold(bus, 'patron-A')

  const publisher = bus.publisherFor('lending', 'patron')
  opened.ports.transaction(() => {
    publisher(
      newEvent({
        type: 'BookPlacedOnHold',
        aggregateId: 'book-1',
        payload: { bookId: 'book-1', patronId: 'patron-B', till: 9000 },
        eventId: 'hold-B',
        occurredAt: clock.now(),
        correlationId: 'correlation-hold-B',
        causationId: null,
      }),
    )
  })

  const outbox = opened.ports.outbox
  const markSent = outbox.markSent.bind(outbox)
  let crashed = false
  outbox.markSent = (eventId: string): void => {
    if (!crashed) {
      crashed = true
      throw new Error('crash before markSent')
    }
    markSent(eventId)
  }

  const dispatcher = createDispatcher({ bus, clock, maxAttempts: 5 })
  assert.throws(() => dispatcher.dispatchOnce(), /crash before markSent/)

  const published = outbox
    .due(0)
    .filter((row) => row.event.type === 'BookDuplicateHoldFound')
  assert.equal(published.length, 1)
  const duplicate = published[0]
  assert.ok(duplicate)
  assert.deepEqual(duplicate.event.payload, {
    bookId: 'book-1',
    firstPatronId: 'patron-A',
    secondPatronId: 'patron-B',
    libraryBranchId: 'branch-1',
  })

  assert.equal(dispatcher.dispatchOnce(), 1)
  const newDuplicates = outbox
    .due(0)
    .filter((row) => row.event.type === 'BookDuplicateHoldFound')
  assert.equal(newDuplicates.length, 0)
  opened.close()
})

test('S18: a repeat hold by the same patron publishes nothing', () => {
  const { opened, bus } = createApp()
  addBook(bus)
  placeHold(bus, 'patron-A')
  placeHold(bus, 'patron-A')

  const book = createBooks(opened.book).find(bookId('book-1'))
  assert.ok(book)
  assert.ok(book.state === 'OnHold')
  assert.equal(book.version, 1)
  assert.equal(opened.ports.outbox.due(0).length, 0)
  opened.close()
})

test('S20/F10: saving from a stale version throws AggregateRootIsStale and keeps the stored version', () => {
  const { opened, bus } = createApp()
  addBook(bus)
  const books = createBooks(opened.book)
  const first = books.find(bookId('book-1'))
  assert.ok(first)

  const current = placeOnHold(first, patronId('patron-A'), null)
  books.save(current, first.version)
  assert.equal(books.find(bookId('book-1'))?.version, 1)

  const stale = placeOnHold(first, patronId('patron-B'), null)
  assert.throws(
    () => books.save(stale, first.version),
    (error: unknown) => error instanceof AggregateRootIsStale,
  )

  const stored = books.find(bookId('book-1'))
  assert.ok(stored)
  assert.equal(stored.version, 1)
  assert.ok(stored.state === 'OnHold')
  assert.equal(stored.byPatron, 'patron-A')
  opened.close()
})

test('events about an unknown book id are ignored', () => {
  const { opened, bus } = createApp()
  deliverBook(
    bus,
    'BookPlacedOnHold',
    { bookId: 'missing', patronId: 'patron-A', till: null },
    'unknown-hold',
  )
  deliverBook(
    bus,
    'BookHoldCanceled',
    { bookId: 'missing', patronId: 'patron-A' },
    'unknown-cancel',
  )
  deliverBook(
    bus,
    'BookHoldExpired',
    { bookId: 'missing', patronId: 'patron-A' },
    'unknown-expire',
  )
  deliverBook(
    bus,
    'BookCheckedOut',
    { bookId: 'missing', patronId: 'patron-A' },
    'unknown-checkout',
  )
  deliverBook(
    bus,
    'BookReturned',
    { bookId: 'missing', patronId: 'patron-A' },
    'unknown-return',
  )

  assert.equal(createBooks(opened.book).find(bookId('missing')), undefined)
  assert.equal(opened.ports.outbox.due(0).length, 0)
  opened.close()
})

test('a BookPlacedOnHold without a till is malformed, not an open-ended hold', () => {
  const { opened, bus } = createApp()
  addBook(bus)

  assert.throws(
    () =>
      deliverBook(
        bus,
        'BookPlacedOnHold',
        { bookId: 'book-1', patronId: 'patron-A' },
        'malformed-hold',
      ),
    (error: unknown) =>
      error instanceof MalformedEvent &&
      error.eventType === 'BookPlacedOnHold' &&
      error.eventId === 'malformed-hold' &&
      error.field === 'till' &&
      error.message.includes('till'),
  )

  const book = createBooks(opened.book).find(bookId('book-1'))
  assert.ok(book)
  assert.equal(book.state, 'Available')
  opened.close()
})

test('libraryBranchIdOf and bookIdOf trim and reject whitespace-only input', () => {
  const branch = libraryBranchIdOf(' branch-1 ')
  assert.ok(branch.ok)
  assert.equal(branch.value, 'branch-1')
  assert.equal(libraryBranchIdOf('   ').ok, false)

  const book = bookIdOf(' book-1 ')
  assert.ok(book.ok)
  assert.equal(book.value, 'book-1')
  assert.equal(bookIdOf('   ').ok, false)
})
