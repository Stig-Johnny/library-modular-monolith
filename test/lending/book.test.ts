import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { AggregateRootIsStale, createBus, newEvent, type Bus } from '../../src/commons/index.ts'
import { createLending, openLending } from '../../src/lending/index.ts'
import {
  createBookQueries,
  createBooks,
  placeOnHold,
} from '../../src/lending/book/index.ts'
import { FakeClock } from '../support/memory.ts'

type LendingDatabase = ReturnType<typeof openLending>

function databasePath(): string {
  return join(mkdtempSync(join(tmpdir(), 'lending-')), 'lending.db')
}

// Test scaffolding until J06-C2 (patron) and J06-D (dailysheet) add their handlers.
const PENDING_HANDLES = [
  { component: 'dailysheet', type: 'BookPlacedOnHold' },
  { component: 'dailysheet', type: 'BookHoldCanceled' },
  { component: 'dailysheet', type: 'BookCheckedOut' },
  { component: 'dailysheet', type: 'BookReturned' },
  { component: 'dailysheet', type: 'BookHoldExpired' },
  { component: 'dailysheet', type: 'OverdueCheckoutRegistered' },
  { component: 'patron', type: 'BookDuplicateHoldFound' },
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
} {
  const opened = openLending(databasePath())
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
  return { opened, bus }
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
  if (handler === undefined) return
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
  bookId = 'book-1',
  bookType = 'Circulating',
  libraryBranchId = 'branch-1',
): void {
  deliverBook(
    bus,
    'BookInstanceAddedToCatalogue',
    { bookId, bookType, libraryBranchId },
    'added-' + bookId,
  )
}

function placeHold(
  bus: Bus,
  patronId: string,
  till: number | null = 5000,
  bookId = 'book-1',
): void {
  deliverBook(
    bus,
    'BookPlacedOnHold',
    { bookId, patronId, till },
    'hold-' + patronId + '-' + bookId,
  )
}

test('S3: BookInstanceAddedToCatalogue stores an available copy at the event branch', () => {
  const { opened, bus } = createApp()
  addBook(bus, 'book-1', 'Restricted', 'branch-2')

  const book = createBooks(opened.book).find('book-1')
  assert.ok(book)
  if (book === undefined) return
  assert.equal(book.state, 'Available')
  assert.equal(book.bookType, 'Restricted')
  assert.equal(book.libraryBranchId, 'branch-2')
  assert.equal(book.version, 0)
  assert.deepEqual(createBookQueries(opened.book).findAvailableBook('book-1'), {
    bookId: 'book-1',
    bookType: 'Restricted',
    libraryBranchId: 'branch-2',
  })
  opened.close()
})

test('S16: BookPlacedOnHold puts an available copy on hold until the event till', () => {
  const { opened, bus } = createApp()
  addBook(bus)
  placeHold(bus, 'patron-A', 5000)

  const book = createBooks(opened.book).find('book-1')
  assert.ok(book)
  if (book === undefined) return
  assert.equal(book.state, 'OnHold')
  assert.equal(book.version, 1)
  if (book.state === 'OnHold') {
    assert.equal(book.byPatron, 'patron-A')
    assert.equal(book.till, 5000)
  }
  assert.deepEqual(createBookQueries(opened.book).findBookOnHold('book-1', 'patron-A'), {
    bookId: 'book-1',
    bookType: 'Circulating',
    libraryBranchId: 'branch-1',
  })
  opened.close()
})

test('S17/F2: BookHoldCanceled releases the book only when the holder cancels', () => {
  const { opened, bus } = createApp()
  addBook(bus)
  placeHold(bus, 'patron-A')

  deliverBook(bus, 'BookHoldCanceled', { bookId: 'book-1', patronId: 'patron-B' }, 'cancel-B')
  let book = createBooks(opened.book).find('book-1')
  assert.ok(book)
  if (book === undefined) return
  assert.equal(book.state, 'OnHold')
  assert.equal(book.version, 1)
  if (book.state === 'OnHold') assert.equal(book.byPatron, 'patron-A')

  deliverBook(bus, 'BookHoldCanceled', { bookId: 'book-1', patronId: 'patron-A' }, 'cancel-A')
  book = createBooks(opened.book).find('book-1')
  assert.ok(book)
  if (book === undefined) return
  assert.equal(book.state, 'Available')
  assert.equal(book.version, 2)
  opened.close()
})

test('S17/F2: BookHoldExpired releases the book only when the holder expires', () => {
  const { opened, bus } = createApp()
  addBook(bus)
  placeHold(bus, 'patron-A')

  deliverBook(bus, 'BookHoldExpired', { bookId: 'book-1', patronId: 'patron-B' }, 'expire-B')
  let book = createBooks(opened.book).find('book-1')
  assert.ok(book)
  if (book === undefined) return
  assert.equal(book.state, 'OnHold')
  assert.equal(book.version, 1)

  deliverBook(bus, 'BookHoldExpired', { bookId: 'book-1', patronId: 'patron-A' }, 'expire-A')
  book = createBooks(opened.book).find('book-1')
  assert.ok(book)
  if (book === undefined) return
  assert.equal(book.state, 'Available')
  assert.equal(book.version, 2)
  opened.close()
})

test('S17/F2: BookCheckedOut and BookReturned follow only the holding patron', () => {
  const { opened, bus } = createApp()
  addBook(bus)
  placeHold(bus, 'patron-A')

  deliverBook(bus, 'BookCheckedOut', { bookId: 'book-1', patronId: 'patron-B' }, 'checkout-B')
  let book = createBooks(opened.book).find('book-1')
  assert.ok(book)
  if (book === undefined) return
  assert.equal(book.state, 'OnHold')
  assert.equal(book.version, 1)

  deliverBook(bus, 'BookReturned', { bookId: 'book-1', patronId: 'patron-A' }, 'return-OnHold')
  book = createBooks(opened.book).find('book-1')
  assert.ok(book)
  if (book === undefined) return
  assert.equal(book.state, 'OnHold')
  assert.equal(book.version, 1)

  deliverBook(bus, 'BookCheckedOut', { bookId: 'book-1', patronId: 'patron-A' }, 'checkout-A')
  book = createBooks(opened.book).find('book-1')
  assert.ok(book)
  if (book === undefined) return
  assert.equal(book.state, 'CheckedOut')
  assert.equal(book.version, 2)
  if (book.state === 'CheckedOut') assert.equal(book.byPatron, 'patron-A')

  deliverBook(bus, 'BookReturned', { bookId: 'book-1', patronId: 'patron-A' }, 'return-A')
  book = createBooks(opened.book).find('book-1')
  assert.ok(book)
  if (book === undefined) return
  assert.equal(book.state, 'Available')
  assert.equal(book.version, 3)
  opened.close()
})

test('S18: a hold by a second patron publishes BookDuplicateHoldFound exactly once', () => {
  const { opened, bus } = createApp()
  addBook(bus)
  placeHold(bus, 'patron-A')

  deliverBook(bus, 'BookPlacedOnHold', { bookId: 'book-1', patronId: 'patron-B', till: 9000 }, 'hold-B')
  const book = createBooks(opened.book).find('book-1')
  assert.ok(book)
  if (book === undefined) return
  assert.equal(book.state, 'OnHold')
  assert.equal(book.version, 1)
  if (book.state === 'OnHold') assert.equal(book.byPatron, 'patron-A')

  const rows = opened.ports.outbox.due(0)
  assert.equal(rows.length, 1)
  const row = rows[0]
  assert.ok(row)
  if (row === undefined) return
  assert.deepEqual(row.publisher, { module: 'lending', component: 'book' })
  assert.equal(row.event.type, 'BookDuplicateHoldFound')
  assert.equal(row.event.aggregateId, 'book-1')
  assert.deepEqual(row.event.payload, {
    bookId: 'book-1',
    firstPatronId: 'patron-A',
    secondPatronId: 'patron-B',
    libraryBranchId: 'branch-1',
  })
  opened.close()
})

test('S18: a repeat hold by the same patron publishes nothing', () => {
  const { opened, bus } = createApp()
  addBook(bus)
  placeHold(bus, 'patron-A')
  placeHold(bus, 'patron-A')

  const book = createBooks(opened.book).find('book-1')
  assert.ok(book)
  if (book === undefined) return
  assert.equal(book.state, 'OnHold')
  assert.equal(book.version, 1)
  assert.equal(opened.ports.outbox.due(0).length, 0)
  opened.close()
})

test('S20/F10: saving from a stale version throws AggregateRootIsStale and keeps the stored version', () => {
  const { opened, bus } = createApp()
  addBook(bus)
  const books = createBooks(opened.book)
  const first = books.find('book-1')
  assert.ok(first)
  if (first === undefined) return

  const current = placeOnHold(first, 'patron-A', null)
  books.save(current, first.version)
  assert.equal(books.find('book-1')?.version, 1)

  const stale = placeOnHold(first, 'patron-B', null)
  assert.throws(
    () => books.save(stale, first.version),
    (error: unknown) => error instanceof AggregateRootIsStale,
  )

  const stored = books.find('book-1')
  assert.ok(stored)
  if (stored === undefined) return
  assert.equal(stored.version, 1)
  assert.equal(stored.state, 'OnHold')
  if (stored.state === 'OnHold') assert.equal(stored.byPatron, 'patron-A')
  opened.close()
})

test('events about an unknown book id are ignored', () => {
  const { opened, bus } = createApp()
  deliverBook(bus, 'BookPlacedOnHold', { bookId: 'missing', patronId: 'patron-A', till: null }, 'unknown-hold')
  deliverBook(bus, 'BookHoldCanceled', { bookId: 'missing', patronId: 'patron-A' }, 'unknown-cancel')
  deliverBook(bus, 'BookHoldExpired', { bookId: 'missing', patronId: 'patron-A' }, 'unknown-expire')
  deliverBook(bus, 'BookCheckedOut', { bookId: 'missing', patronId: 'patron-A' }, 'unknown-checkout')
  deliverBook(bus, 'BookReturned', { bookId: 'missing', patronId: 'patron-A' }, 'unknown-return')

  assert.equal(createBooks(opened.book).find('missing'), undefined)
  assert.equal(opened.ports.outbox.due(0).length, 0)
  opened.close()
})
