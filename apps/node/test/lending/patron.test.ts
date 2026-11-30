import assert from 'node:assert/strict'
import test from 'node:test'

import {
  bookIdOf,
  type BookId,
  type BookType,
} from '../../src/catalogue/index.ts'
import {
  AggregateRootIsStale,
  createBus,
  createDispatcher,
  libraryBranchIdOf,
  noFlowRecorder,
  ValidationError,
  type Bus,
  type DomainEvent,
  type LibraryBranchId,
} from '../../src/commons/index.ts'
import { createLending, openLending } from '../../src/lending/index.ts'
import { newAvailableBook } from '../../src/lending/book/domain/book.ts'
import { createBooks } from '../../src/lending/book/infrastructure/books.ts'
import { placeOnHold as placeHoldOnPatron } from '../../src/lending/patron/domain/index.ts'
import { createPatrons } from '../../src/lending/patron/infrastructure/patrons.ts'
import { patronIdOf, type PatronId } from '../../src/lending/patron/index.ts'
import { FakeClock } from '../support/memory.ts'

type LendingDatabase = ReturnType<typeof openLending>
type App = ReturnType<typeof createLending>

function createApp(): {
  opened: LendingDatabase
  bus: Bus
  clock: FakeClock
  lending: App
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
  const lending = createLending({ lending: opened, bus, clock, ids, recorder: noFlowRecorder })
  bus.seal()
  return { opened, bus, clock, lending }
}

function patronId(input: string): PatronId {
  const parsed = patronIdOf(input)
  assert.ok(parsed.ok)
  return parsed.value
}

function bookId(input: string): BookId {
  const parsed = bookIdOf(input)
  assert.ok(parsed.ok)
  return parsed.value
}

function branch(input: string): LibraryBranchId {
  const parsed = libraryBranchIdOf(input)
  assert.ok(parsed.ok)
  return parsed.value
}

function addBook(
  opened: LendingDatabase,
  id = 'book-1',
  bookType: BookType = 'Circulating',
  branchId = 'branch-1',
): void {
  createBooks(opened.book).insert(
    newAvailableBook({
      bookId: bookId(id),
      bookType,
      libraryBranchId: branch(branchId),
    }),
  )
}

function eventsOf(opened: LendingDatabase): DomainEvent[] {
  return opened.ports.outbox.due(0).map((row) => row.event)
}

function eventsOfType(
  opened: LendingDatabase,
  type: string,
): DomainEvent[] {
  return eventsOf(opened).filter((event) => event.type === type)
}

function holdBooks(
  lending: App,
  opened: LendingDatabase,
  patron: PatronId,
  books: readonly string[],
): void {
  for (const id of books) {
    addBook(opened, id)
    const result = lending.placeOnHold({
      patronId: patron,
      bookId: bookId(id),
      holdDays: 7,
    })
    if (!result.ok) assert.fail('expected a hold for ' + id)
  }
}

function addOverdue(
  opened: LendingDatabase,
  patron: PatronId,
  count: number,
  branchId = 'branch-1',
): void {
  const patrons = createPatrons(opened.patron)
  const stored = patrons.find(patron)
  assert.ok(stored)
  const overdueCheckouts = []
  for (let index = 0; index < count; index += 1) {
    overdueCheckouts.push({
      bookId: bookId('overdue-' + index),
      libraryBranchId: branch(branchId),
    })
  }
  patrons.save(
    {
      ...stored,
      overdueCheckouts,
      version: stored.version + 1,
    },
    stored.version,
  )
}

test('S4/F1: a regular patron cannot hold a restricted book', () => {
  const { opened, lending } = createApp()
  addBook(opened, 'book-1', 'Restricted')
  const patron = lending.createPatron({ patronType: 'Regular' })

  const result = lending.placeOnHold({
    patronId: patron.patronId,
    bookId: bookId('book-1'),
    holdDays: 7,
  })
  if (result.ok) assert.fail('expected a rejection')
  assert.deepEqual(result.error, {
    reason: 'Regular patrons cannot hold restricted books',
  })

  const failed = eventsOfType(opened, 'BookHoldFailed')
  assert.equal(failed.length, 1)
  assert.deepEqual(failed[0]?.payload, {
    patronId: patron.patronId,
    bookId: 'book-1',
    libraryBranchId: 'branch-1',
    reason: 'Regular patrons cannot hold restricted books',
  })
  assert.equal(eventsOfType(opened, 'BookPlacedOnHold').length, 0)
  assert.equal(createPatrons(opened.patron).find(patron.patronId)?.holds.length, 0)
  opened.close()
})

test('S5: a researcher can hold a circulating book', () => {
  const { opened, lending } = createApp()
  addBook(opened)
  const patron = lending.createPatron({ patronType: 'Researcher' })

  const result = lending.placeOnHold({
    patronId: patron.patronId,
    bookId: bookId('book-1'),
    holdDays: 7,
  })
  if (!result.ok) assert.fail('expected the hold to be placed')

  const placed = eventsOfType(opened, 'BookPlacedOnHold')
  assert.equal(placed.length, 1)
  assert.deepEqual(placed[0]?.payload, {
    patronId: patron.patronId,
    bookId: 'book-1',
    libraryBranchId: 'branch-1',
    till: 1000 + 7 * 86_400_000,
  })
  opened.close()
})

test('S6: a regular patron with five holds cannot hold another book', () => {
  const { opened, lending } = createApp()
  const patron = lending.createPatron({ patronType: 'Regular' })
  holdBooks(lending, opened, patron.patronId, [
    'book-1',
    'book-2',
    'book-3',
    'book-4',
    'book-5',
  ])
  addBook(opened, 'book-6')

  const result = lending.placeOnHold({
    patronId: patron.patronId,
    bookId: bookId('book-6'),
    holdDays: 7,
  })
  if (result.ok) assert.fail('expected a rejection')
  assert.deepEqual(result.error, { reason: 'patron cannot hold more books' })
  assert.equal(eventsOfType(opened, 'BookPlacedOnHold').length, 5)
  assert.equal(createPatrons(opened.patron).find(patron.patronId)?.holds.length, 5)
  opened.close()
})

test('S7: two overdue checkouts at the book branch block a hold', () => {
  const { opened, lending } = createApp()
  addBook(opened)
  const patron = lending.createPatron({ patronType: 'Regular' })
  addOverdue(opened, patron.patronId, 2)

  const result = lending.placeOnHold({
    patronId: patron.patronId,
    bookId: bookId('book-1'),
    holdDays: 7,
  })
  if (result.ok) assert.fail('expected a rejection')
  assert.deepEqual(result.error, {
    reason: 'cannot place on hold when there are overdue checkouts',
  })

  const failed = eventsOfType(opened, 'BookHoldFailed')
  assert.equal(failed.length, 1)
  assert.deepEqual(failed[0]?.payload, {
    patronId: patron.patronId,
    bookId: 'book-1',
    libraryBranchId: 'branch-1',
    reason: 'cannot place on hold when there are overdue checkouts',
  })
  opened.close()
})

test('S8: overdue checkouts at another branch do not block a hold', () => {
  const { opened, lending } = createApp()
  addBook(opened, 'book-1', 'Circulating', 'branch-1')
  const patron = lending.createPatron({ patronType: 'Regular' })
  addOverdue(opened, patron.patronId, 2, 'branch-2')

  const result = lending.placeOnHold({
    patronId: patron.patronId,
    bookId: bookId('book-1'),
    holdDays: 7,
  })
  if (!result.ok) assert.fail('expected the hold to be placed')
  assert.equal(eventsOfType(opened, 'BookPlacedOnHold').length, 1)
  opened.close()
})

test('S9: a regular patron cannot place an open ended hold', () => {
  const { opened, lending } = createApp()
  addBook(opened)
  const patron = lending.createPatron({ patronType: 'Regular' })

  const result = lending.placeOnHold({
    patronId: patron.patronId,
    bookId: bookId('book-1'),
    holdDays: null,
  })
  if (result.ok) assert.fail('expected a rejection')
  assert.deepEqual(result.error, {
    reason: 'regular patron cannot place open ended holds',
  })
  opened.close()
})

test('S10: a researcher can place an open ended hold', () => {
  const { opened, lending } = createApp()
  addBook(opened)
  const patron = lending.createPatron({ patronType: 'Researcher' })

  const result = lending.placeOnHold({
    patronId: patron.patronId,
    bookId: bookId('book-1'),
    holdDays: null,
  })
  if (!result.ok) assert.fail('expected the hold to be placed')

  const placed = eventsOfType(opened, 'BookPlacedOnHold')
  assert.equal(placed.length, 1)
  assert.deepEqual(placed[0]?.payload, {
    patronId: patron.patronId,
    bookId: 'book-1',
    libraryBranchId: 'branch-1',
    till: null,
  })
  opened.close()
})

test('S11: a close ended hold of N days ends N days after it starts', () => {
  const { opened, lending } = createApp()
  addBook(opened)
  const patron = lending.createPatron({ patronType: 'Regular' })

  const result = lending.placeOnHold({
    patronId: patron.patronId,
    bookId: bookId('book-1'),
    holdDays: 3,
  })
  if (!result.ok) assert.fail('expected the hold to be placed')

  const placed = eventsOfType(opened, 'BookPlacedOnHold')
  assert.equal(placed.length, 1)
  assert.deepEqual(placed[0]?.payload, {
    patronId: patron.patronId,
    bookId: 'book-1',
    libraryBranchId: 'branch-1',
    till: 1000 + 3 * 86_400_000,
  })
  opened.close()
})

test('S12: the hold that makes exactly five also reaches the maximum', () => {
  const { opened, lending } = createApp()
  const patron = lending.createPatron({ patronType: 'Regular' })
  holdBooks(lending, opened, patron.patronId, [
    'book-1',
    'book-2',
    'book-3',
    'book-4',
  ])
  addBook(opened, 'book-5')

  const result = lending.placeOnHold({
    patronId: patron.patronId,
    bookId: bookId('book-5'),
    holdDays: 7,
  })
  if (!result.ok) assert.fail('expected the hold to be placed')

  const maximum = eventsOfType(opened, 'MaximumNumberOfHoldsReached')
  assert.equal(maximum.length, 1)
  assert.deepEqual(maximum[0]?.payload, {
    patronId: patron.patronId,
    numberOfHolds: 5,
  })
  assert.equal(createPatrons(opened.patron).find(patron.patronId)?.holds.length, 5)
  opened.close()
})

test('F11: a researcher reaching five holds gets no maximum warning', () => {
  const { opened, lending } = createApp()
  const patron = lending.createPatron({ patronType: 'Researcher' })
  holdBooks(lending, opened, patron.patronId, [
    'book-1',
    'book-2',
    'book-3',
    'book-4',
    'book-5',
  ])

  assert.equal(eventsOfType(opened, 'MaximumNumberOfHoldsReached').length, 0)
  opened.close()
})

test('S-3/F1: a second hold on the same copy by the same patron is rejected and published', () => {
  const { opened, lending } = createApp()
  addBook(opened)
  const patron = lending.createPatron({ patronType: 'Regular' })

  const first = lending.placeOnHold({
    patronId: patron.patronId,
    bookId: bookId('book-1'),
    holdDays: 7,
  })
  if (!first.ok) assert.fail('expected the first hold')

  const second = lending.placeOnHold({
    patronId: patron.patronId,
    bookId: bookId('book-1'),
    holdDays: 7,
  })
  if (second.ok) assert.fail('expected the second hold to be rejected')
  assert.deepEqual(second.error, {
    reason: 'patron already holds this book',
  })

  const failed = eventsOfType(opened, 'BookHoldFailed')
  assert.equal(failed.length, 1)
  assert.deepEqual(failed[0]?.payload, {
    patronId: patron.patronId,
    bookId: 'book-1',
    libraryBranchId: 'branch-1',
    reason: 'patron already holds this book',
  })
  assert.equal(eventsOfType(opened, 'BookPlacedOnHold').length, 1)
  assert.equal(createPatrons(opened.patron).find(patron.patronId)?.holds.length, 1)
  opened.close()
})

test('S4-S12: policies run in order and the first rejection wins', () => {
  const { opened, lending } = createApp()
  const regular = lending.createPatron({ patronType: 'Regular' })
  holdBooks(lending, opened, regular.patronId, [
    'book-1',
    'book-2',
    'book-3',
    'book-4',
    'book-5',
  ])
  addOverdue(opened, regular.patronId, 2, 'branch-1')
  addBook(opened, 'book-6', 'Restricted', 'branch-1')

  const restricted = lending.placeOnHold({
    patronId: regular.patronId,
    bookId: bookId('book-6'),
    holdDays: null,
  })
  if (restricted.ok) assert.fail('expected the restricted book rejection')
  assert.deepEqual(restricted.error, {
    reason: 'Regular patrons cannot hold restricted books',
  })

  addBook(opened, 'book-7', 'Circulating', 'branch-1')
  const overdue = lending.placeOnHold({
    patronId: regular.patronId,
    bookId: bookId('book-7'),
    holdDays: 7,
  })
  if (overdue.ok) assert.fail('expected the overdue rejection')
  assert.deepEqual(overdue.error, {
    reason: 'cannot place on hold when there are overdue checkouts',
  })

  const other = lending.createPatron({ patronType: 'Regular' })
  holdBooks(lending, opened, other.patronId, [
    'book-8',
    'book-9',
    'book-10',
    'book-11',
    'book-12',
  ])
  addBook(opened, 'book-13', 'Circulating', 'branch-1')
  const maximum = lending.placeOnHold({
    patronId: other.patronId,
    bookId: bookId('book-13'),
    holdDays: null,
  })
  if (maximum.ok) assert.fail('expected the maximum holds rejection')
  assert.deepEqual(maximum.error, { reason: 'patron cannot hold more books' })
  opened.close()
})

test('S11: holdDays must be a whole number of at least one', () => {
  const { opened, lending } = createApp()
  // J07-3 review R1: 366 and 2e8 days are refused too (MAXIMUM_HOLD_DAYS).
  for (const holdDays of [0, -1, 1.5, 366, 200_000_000]) {
    const result = lending.placeOnHold({
      patronId: patronId('missing'),
      bookId: bookId('book-1'),
      holdDays,
    })
    if (result.ok) assert.fail('expected a validation error')
    assert.ok(result.error instanceof ValidationError)
  }
  assert.equal(eventsOf(opened).length, 0)
  opened.close()
})

test('F1: an unknown patron is rejected without an event', () => {
  const { opened, lending } = createApp()
  const result = lending.placeOnHold({
    patronId: patronId('missing'),
    bookId: bookId('book-1'),
    holdDays: 7,
  })
  if (result.ok) assert.fail('expected a rejection')
  assert.deepEqual(result.error, { reason: 'patron not found' })
  assert.equal(eventsOf(opened).length, 0)
  opened.close()
})

test('F1: a missing available book publishes BookHoldFailed', () => {
  const { opened, lending } = createApp()
  const patron = lending.createPatron({ patronType: 'Regular' })

  const result = lending.placeOnHold({
    patronId: patron.patronId,
    bookId: bookId('book-1'),
    holdDays: 7,
  })
  if (result.ok) assert.fail('expected a rejection')
  assert.deepEqual(result.error, { reason: 'book is not available' })

  const failed = eventsOfType(opened, 'BookHoldFailed')
  assert.equal(failed.length, 1)
  assert.deepEqual(failed[0]?.payload, {
    patronId: patron.patronId,
    bookId: 'book-1',
    libraryBranchId: null,
    reason: 'book is not available',
  })
  opened.close()
})

test('S19: real path duplicate holds are compensated for the second patron', () => {
  const { opened, bus, clock, lending } = createApp()
  addBook(opened)
  const first = lending.createPatron({ patronType: 'Regular' })
  const second = lending.createPatron({ patronType: 'Regular' })

  const firstHold = lending.placeOnHold({
    patronId: first.patronId,
    bookId: bookId('book-1'),
    holdDays: 7,
  })
  if (!firstHold.ok) assert.fail('expected the first hold')
  const secondHold = lending.placeOnHold({
    patronId: second.patronId,
    bookId: bookId('book-1'),
    holdDays: 7,
  })
  if (!secondHold.ok) assert.fail('expected the second hold')

  clock.advance(5_000)

  const dispatcher = createDispatcher({ bus, clock, maxAttempts: 5 })
  let duplicate: DomainEvent | undefined
  for (let pass = 0; pass < 20 && duplicate === undefined; pass += 1) {
    if (dispatcher.dispatchOnce() === 0) break
    duplicate = eventsOfType(opened, 'BookDuplicateHoldFound')[0]
  }
  assert.ok(duplicate)

  clock.advance(3_000)

  const cancellations = new Map<string, DomainEvent>()
  for (let pass = 0; pass < 20; pass += 1) {
    if (dispatcher.dispatchOnce() === 0) break
    for (const row of opened.ports.outbox.due(clock.now())) {
      if (row.event.type === 'BookHoldCanceled') {
        cancellations.set(row.event.eventId, row.event)
      }
    }
  }
  assert.equal(cancellations.size, 1)
  const cancellation = [...cancellations.values()][0]
  assert.ok(cancellation)
  assert.deepEqual(cancellation.payload, {
    patronId: second.patronId,
    bookId: 'book-1',
    libraryBranchId: 'branch-1',
    reason: 'duplicate',
  })
  assert.equal(cancellation.occurredAt, clock.now())
  assert.notEqual(cancellation.occurredAt, duplicate.occurredAt)

  const book = createBooks(opened.book).find(bookId('book-1'))
  assert.ok(book)
  assert.ok(book.state === 'OnHold')
  assert.equal(book.byPatron, first.patronId)

  const patrons = createPatrons(opened.patron)
  const firstStored = patrons.find(first.patronId)
  assert.ok(firstStored)
  assert.equal(firstStored.holds.length, 1)
  const secondStored = patrons.find(second.patronId)
  assert.ok(secondStored)
  assert.equal(secondStored.holds.length, 0)
  opened.close()
})

test('F10: saving a patron from a stale version throws AggregateRootIsStale', () => {
  const { opened, lending } = createApp()
  addBook(opened, 'book-1')
  addBook(opened, 'book-2')
  const patron = lending.createPatron({ patronType: 'Regular' })
  const patrons = createPatrons(opened.patron)
  const first = patrons.find(patron.patronId)
  assert.ok(first)

  const bookOne = {
    bookId: bookId('book-1'),
    bookType: 'Circulating' as const,
    libraryBranchId: branch('branch-1'),
  }
  const current = placeHoldOnPatron(first, bookOne, 5000)
  if (!current.ok) assert.fail('expected a hold')
  patrons.save(current.value.patron, first.version)
  assert.equal(patrons.find(patron.patronId)?.version, 1)

  const stale = placeHoldOnPatron(
    first,
    { ...bookOne, bookId: bookId('book-2') },
    5000,
  )
  if (!stale.ok) assert.fail('expected a hold')
  assert.throws(
    () => patrons.save(stale.value.patron, first.version),
    (error: unknown) => error instanceof AggregateRootIsStale,
  )

  const stored = patrons.find(patron.patronId)
  assert.ok(stored)
  assert.equal(stored.version, 1)
  assert.equal(stored.holds.length, 1)
  opened.close()
})
