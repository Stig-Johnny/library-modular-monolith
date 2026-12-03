import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createCatalogue,
  openCatalogue,
  type Catalogue,
} from '../../src/catalogue/index.ts'
import {
  createBus,
  newEvent,
  noFlowRecorder,
  PublisherError,
  ValidationError,
} from '../../src/commons/index.ts'
import { FakeClock } from '../support/memory.ts'

function createApp(): {
  app: Catalogue
  opened: ReturnType<typeof openCatalogue>
} {
  const opened = openCatalogue(':memory:')
  const bus = createBus({ modules: { catalogue: opened.ports } })
  bus.seal()
  let next = 0
  const app = createCatalogue({
    catalogue: opened,
    bus,
    clock: new FakeClock(1000),
    recorder: noFlowRecorder,
    ids: {
      next(): string {
        next += 1
        return 'id-' + next
      },
    },
  })
  return { app, opened }
}

function addSampleBook(app: Catalogue): string {
  const result = app.addBook({
    isbn: '123456789X',
    title: 'Domain-Driven Design',
    author: 'Eric Evans',
  })
  if (!result.ok) assert.fail('addSampleBook must succeed')
  return result.value.id
}

test('S1: adding a book persists it', () => {
  const { app, opened } = createApp()
  const result = app.addBook({
    isbn: '123456789X',
    title: '  Domain-Driven Design  ',
    author: ' Eric Evans ',
  })
  if (!result.ok) assert.fail('addBook must succeed')

  const rows = opened.capability.sql`
    SELECT isbn, title, author
    FROM catalogue_book
  `.rows
  const row = rows[0]
  assert.ok(row !== undefined)
  assert.equal(row.isbn, '123456789X')
  assert.equal(row.title, 'Domain-Driven Design')
  assert.equal(row.author, 'Eric Evans')
  opened.close()
})

test('S1: an invalid ISBN is rejected', () => {
  const { app, opened } = createApp()
  for (const isbn of ['123', '12345678X9', '123456789Y', '123456789|']) {
    const result = app.addBook({
      isbn,
      title: 'Dune',
      author: 'Frank Herbert',
    })
    const error = result.ok ? undefined : result.error
    assert.ok(error instanceof ValidationError)
    assert.equal(error.field, 'isbn')
    assert.equal(opened.capability.sql`SELECT id FROM catalogue_book`.rows.length, 0)
  }
  opened.close()
})

test('S1: a blank title or author is rejected', () => {
  const { app, opened } = createApp()
  const blankTitle = app.addBook({
    isbn: '123456789X',
    title: '   ',
    author: 'Frank Herbert',
  })
  const titleError = blankTitle.ok ? undefined : blankTitle.error
  assert.ok(titleError instanceof ValidationError)
  assert.equal(titleError.field, 'title')

  const blankAuthor = app.addBook({
    isbn: '123456789X',
    title: 'Dune',
    author: '\t',
  })
  const authorError = blankAuthor.ok ? undefined : blankAuthor.error
  assert.ok(authorError instanceof ValidationError)
  assert.equal(authorError.field, 'author')
  assert.equal(opened.capability.sql`SELECT id FROM catalogue_book`.rows.length, 0)
  opened.close()
})

test('S2: adding an instance stores it with its type and branch', () => {
  const { app, opened } = createApp()
  addSampleBook(app)
  const result = app.addBookInstance({
    isbn: '123456789X',
    bookType: 'Circulating',
    libraryBranchId: 'branch-1',
  })
  if (!result.ok) assert.fail('addBookInstance must succeed')

  const rows = opened.capability.sql`
    SELECT id, isbn, book_type, library_branch_id
    FROM catalogue_book_instance
  `.rows
  const row = rows[0]
  assert.ok(row !== undefined)
  assert.equal(row.isbn, '123456789X')
  assert.equal(row.book_type, 'Circulating')
  assert.equal(row.library_branch_id, 'branch-1')
  assert.equal(row.id, result.value.id)
  opened.close()
})

test('S2: an unknown copy type is rejected without adding an instance', () => {
  const { app, opened } = createApp()
  addSampleBook(app)
  const result = app.addBookInstance({ isbn: '123456789X', bookType: 'Rare', libraryBranchId: 'branch-1' })
  if (result.ok) assert.fail('expected a book type rejection')
  assert.ok(result.error instanceof ValidationError)
  assert.equal(result.error.field, 'bookType')
  assert.equal(opened.capability.sql`SELECT id FROM catalogue_book_instance`.rows.length, 0)
  assert.equal(opened.ports.outbox.due(0).length, 0)
  opened.close()
})

test('S2: an instance for an unknown ISBN is rejected', () => {
  const { app, opened } = createApp()
  const result = app.addBookInstance({
    isbn: '0000000000',
    bookType: 'Circulating',
    libraryBranchId: 'branch-1',
  })
  assert.deepEqual(result, {
    ok: false,
    error: { kind: 'unknown-isbn', isbn: '0000000000' },
  })
  assert.equal(opened.ports.outbox.due(0).length, 0)
  opened.close()
})

test('Event delivery: adding an instance appends exactly one outbox row with its event', () => {
  const { app, opened } = createApp()
  addSampleBook(app)
  const result = app.addBookInstance({
    isbn: '123456789X',
    bookType: 'Restricted',
    libraryBranchId: 'branch-2',
  })
  if (!result.ok) assert.fail('addBookInstance must succeed')

  const rows = opened.ports.outbox.due(0)
  assert.equal(rows.length, 1)
  const stored = rows[0]
  assert.ok(stored !== undefined)
  assert.equal(stored.publisher.module, 'catalogue')
  assert.equal(stored.publisher.component, 'catalogue')
  const bookId = result.value.id
  assert.equal(stored.event.type, 'BookInstanceAddedToCatalogue')
  assert.equal(stored.event.aggregateId, bookId)
  assert.deepEqual(stored.event.payload, {
    bookId,
    isbn: '123456789X',
    bookType: 'Restricted',
    libraryBranchId: 'branch-2',
  })
  opened.close()
})

test('Event delivery: a failed outbox append rolls the stored instance back', () => {
  const { app, opened } = createApp()
  addSampleBook(app)
  opened.ports.outbox.append = () => {
    throw new Error('outbox append failed')
  }
  assert.throws(
    () =>
      app.addBookInstance({
        isbn: '123456789X',
        bookType: 'Circulating',
        libraryBranchId: 'branch-1',
      }),
    /outbox append failed/,
  )

  const rows = opened.capability.sql`
    SELECT id FROM catalogue_book_instance
  `.rows
  assert.equal(rows.length, 0)
  opened.close()
})

test('Event delivery: the bus refuses an event the manifest does not list', () => {
  const opened = openCatalogue(':memory:')
  const bus = createBus({ modules: { catalogue: opened.ports } })
  bus.seal()
  const publish = bus.publisherFor('catalogue', 'catalogue')
  assert.throws(
    () =>
      publish(
        newEvent({
          type: 'BookReturned',
          aggregateId: 'book-1',
          payload: {},
          eventId: 'event-1',
          occurredAt: 0,
          correlationId: 'correlation-1',
          causationId: null,
        }),
      ),
    (error: unknown) => error instanceof PublisherError,
  )
  opened.close()
})
