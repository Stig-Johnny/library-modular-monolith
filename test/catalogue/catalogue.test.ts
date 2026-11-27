import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

import {
  createCatalogue,
  openCatalogue,
  type Catalogue,
} from '../../src/catalogue/index.ts'
import {
  createBus,
  newEvent,
  PublisherError,
} from '../../src/commons/index.ts'
import { FakeClock } from '../support/memory.ts'

function databasePath(): string {
  return join(mkdtempSync(join(tmpdir(), 'catalogue-')), 'catalogue.db')
}

function createApp(path: string): {
  app: Catalogue
  opened: ReturnType<typeof openCatalogue>
} {
  const opened = openCatalogue(path)
  const bus = createBus({ modules: { catalogue: opened.ports } })
  bus.seal()
  let next = 0
  const app = createCatalogue({
    catalogue: opened,
    bus,
    clock: new FakeClock(1000),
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
  assert.equal(result.ok, true)
  return result.ok ? result.value.id : ''
}

test('S1: adding a book persists it', () => {
  const path = databasePath()
  const { app, opened } = createApp(path)
  const result = app.addBook({
    isbn: '123456789X',
    title: '  Domain-Driven Design  ',
    author: ' Eric Evans ',
  })
  assert.equal(result.ok, true)
  opened.close()

  const db = new DatabaseSync(path)
  const row = db.prepare('SELECT isbn, title, author FROM catalogue_book').get()
  assert.equal(row?.isbn, '123456789X')
  assert.equal(row?.title, 'Domain-Driven Design')
  assert.equal(row?.author, 'Eric Evans')
  db.close()
})

test('S2: adding an instance stores it with its type and branch', () => {
  const path = databasePath()
  const { app, opened } = createApp(path)
  addSampleBook(app)
  const result = app.addBookInstance({
    isbn: '123456789X',
    bookType: 'Circulating',
    libraryBranchId: 'branch-1',
  })
  assert.equal(result.ok, true)
  opened.close()

  const db = new DatabaseSync(path)
  const row = db
    .prepare('SELECT id, isbn, book_type, library_branch_id FROM catalogue_book_instance')
    .get()
  assert.equal(row?.isbn, '123456789X')
  assert.equal(row?.book_type, 'Circulating')
  assert.equal(row?.library_branch_id, 'branch-1')
  assert.equal(row?.id, result.ok ? result.value.id : undefined)
  db.close()
})

test('adding an instance appends exactly one outbox row with its event', () => {
  const path = databasePath()
  const { app, opened } = createApp(path)
  addSampleBook(app)
  const result = app.addBookInstance({
    isbn: '123456789X',
    bookType: 'Restricted',
    libraryBranchId: 'branch-2',
  })
  assert.equal(result.ok, true)
  opened.close()

  const db = new DatabaseSync(path)
  const rows = db.prepare('SELECT * FROM catalogue_outbox').all()
  assert.equal(rows.length, 1)
  const stored = rows[0]
  assert.ok(stored !== undefined)
  assert.equal(stored.publisher_module, 'catalogue')
  assert.equal(stored.publisher_component, 'catalogue')
  const event = JSON.parse(String(stored.event_json)) as {
    type: string
    aggregateId: string
    payload: Record<string, unknown>
  }
  const bookId = result.ok ? result.value.id : ''
  assert.equal(event.type, 'BookInstanceAddedToCatalogue')
  assert.equal(event.aggregateId, bookId)
  assert.deepEqual(event.payload, {
    bookId,
    isbn: '123456789X',
    bookType: 'Restricted',
    libraryBranchId: 'branch-2',
  })
  db.close()
})

test('a failed outbox append rolls the stored instance back', () => {
  const path = databasePath()
  const { app, opened } = createApp(path)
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
  opened.close()

  const db = new DatabaseSync(path)
  const row = db
    .prepare('SELECT COUNT(*) AS n FROM catalogue_book_instance')
    .get()
  assert.equal(Number(row?.n), 0)
  db.close()
})

test('the bus refuses an event the manifest does not list', () => {
  const path = databasePath()
  const opened = openCatalogue(path)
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
