import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createBus,
  PublisherError,
  WiringError,
  type DomainEvent,
  type Manifest,
} from '../../src/commons/index.ts'
import { MemoryOutbox } from '../support/memory.ts'

function makeEvent(type: string, eventId = type): DomainEvent {
  return {
    eventId,
    type,
    schemaVersion: 1,
    occurredAt: 0,
    aggregateId: 'aggregate-1',
    causationId: null,
    correlationId: 'correlation-1',
    payload: {},
  }
}

function lendingManifest(): Manifest {
  return {
    publishes: { patron: ['BookPlacedOnHold'] },
    handles: { book: ['BookPlacedOnHold'] },
  }
}

test('seal passes when registered handlers match the manifests', () => {
  const manifests: Record<string, Manifest> = { lending: lendingManifest() }
  const bus = createBus({ manifests, outboxes: { lending: new MemoryOutbox() } })

  bus.subscribe(
    {
      handlerId: 'hold-handler',
      module: 'lending',
      component: 'book',
      type: 'BookPlacedOnHold',
    },
    () => {},
  )

  bus.seal()
})

test('seal lists missing, extra and duplicate handlers', () => {
  const manifests: Record<string, Manifest> = {
    lending: {
      publishes: { patron: ['BookPlacedOnHold'] },
      handles: { book: ['BookPlacedOnHold', 'BookHoldCanceled'] },
    },
  }
  const bus = createBus({ manifests, outboxes: { lending: new MemoryOutbox() } })

  bus.subscribe(
    {
      handlerId: 'h1',
      module: 'lending',
      component: 'book',
      type: 'BookPlacedOnHold',
    },
    () => {},
  )
  bus.subscribe(
    {
      handlerId: 'h2',
      module: 'lending',
      component: 'book',
      type: 'BookCheckedOut',
    },
    () => {},
  )
  bus.subscribe(
    {
      handlerId: 'h1',
      module: 'lending',
      component: 'dailysheet',
      type: 'BookHoldCanceled',
    },
    () => {},
  )

  const problems = [
    'duplicate handlerId: h1',
    'handler not in manifest: BookCheckedOut -> book (lending)',
    'handler not in manifest: BookHoldCanceled -> dailysheet (lending)',
    'missing handler: BookHoldCanceled -> book (lending)',
  ]

  assert.throws(
    () => bus.seal(),
    (error: unknown) => {
      assert.ok(error instanceof WiringError)
      assert.deepEqual(error.problems, problems)
      assert.equal(
        error.message,
        'wiring differs from manifests: ' + problems.join('; '),
      )
      return true
    },
  )
})

test('subscribe after seal throws', () => {
  const manifests: Record<string, Manifest> = { lending: lendingManifest() }
  const bus = createBus({ manifests, outboxes: { lending: new MemoryOutbox() } })
  bus.subscribe(
    {
      handlerId: 'early',
      module: 'lending',
      component: 'book',
      type: 'BookPlacedOnHold',
    },
    () => {},
  )
  bus.seal()

  assert.throws(
    () =>
      bus.subscribe(
        {
          handlerId: 'late',
          module: 'lending',
          component: 'book',
          type: 'BookPlacedOnHold',
        },
        () => {},
      ),
    (error: unknown) =>
      error instanceof Error && error.message.includes('after seal'),
  )
})

test('publisherFor appends allowed events and refuses the rest', () => {
  const outbox = new MemoryOutbox()
  const manifests: Record<string, Manifest> = { lending: lendingManifest() }
  const bus = createBus({ manifests, outboxes: { lending: outbox } })
  const publish = bus.publisherFor('lending', 'patron')
  const event = makeEvent('BookPlacedOnHold')

  publish(event)

  const stored = outbox.stored()
  assert.equal(stored.length, 1)
  assert.equal(stored[0].seq, 1)
  assert.equal(stored[0].event, event)
  assert.deepEqual(stored[0].publisher, { module: 'lending', component: 'patron' })

  assert.throws(
    () => publish(makeEvent('BookHoldCanceled')),
    (error: unknown) => {
      assert.ok(error instanceof PublisherError)
      assert.equal(
        error.message,
        'patron (lending) may not publish BookHoldCanceled',
      )
      return true
    },
  )
  assert.equal(outbox.stored().length, 1)
})
