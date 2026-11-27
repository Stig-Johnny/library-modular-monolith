import assert from 'node:assert/strict'
import test from 'node:test'

import {
  eventField,
  MalformedEvent,
  newEvent,
  nullableIntegerField,
  trimmedNonEmpty,
  type DomainEvent,
} from '../../src/commons/index.ts'

function eventWith(payload: Readonly<Record<string, unknown>>): DomainEvent {
  return newEvent({
    type: 'BookPlacedOnHold',
    aggregateId: 'book-1',
    payload,
    eventId: 'event-1',
    occurredAt: 1000,
    correlationId: 'correlation-1',
    causationId: null,
  })
}

function bookIdField(text: string) {
  return trimmedNonEmpty('bookId', text)
}

function malformedFor(field: string): (error: unknown) => boolean {
  return (error) =>
    error instanceof MalformedEvent &&
    error.eventType === 'BookPlacedOnHold' &&
    error.eventId === 'event-1' &&
    error.field === field
}

test('eventField returns the parsed value of a good field', () => {
  assert.equal(
    eventField(eventWith({ bookId: ' book-1 ' }), 'bookId', bookIdField),
    'book-1',
  )
})

test('eventField throws MalformedEvent naming a missing field', () => {
  assert.throws(
    () => eventField(eventWith({}), 'bookId', bookIdField),
    malformedFor('bookId'),
  )
})

test('eventField throws MalformedEvent naming a non-string field', () => {
  assert.throws(
    () => eventField(eventWith({ bookId: 7 }), 'bookId', bookIdField),
    malformedFor('bookId'),
  )
})

test('eventField throws MalformedEvent naming a field whose parse fails', () => {
  assert.throws(
    () => eventField(eventWith({ bookId: '   ' }), 'bookId', bookIdField),
    malformedFor('bookId'),
  )
})

test('nullableIntegerField accepts null and safe integers, rejects anything else', () => {
  assert.equal(nullableIntegerField(eventWith({ till: null }), 'till'), null)
  assert.equal(nullableIntegerField(eventWith({ till: 5000 }), 'till'), 5000)
  assert.throws(
    () => nullableIntegerField(eventWith({}), 'till'),
    malformedFor('till'),
  )
  assert.throws(
    () => nullableIntegerField(eventWith({ till: '5000' }), 'till'),
    malformedFor('till'),
  )
  assert.throws(
    () => nullableIntegerField(eventWith({ till: 1.5 }), 'till'),
    malformedFor('till'),
  )
})
