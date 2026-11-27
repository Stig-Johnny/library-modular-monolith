import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createBus,
  createDispatcher,
  PublisherError,
  WiringError,
  type DomainEvent,
  type Manifest,
  type ModulePorts,
} from '../../src/commons/index.ts'
import { createMemoryModule, FakeClock } from '../support/memory.ts'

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
  const lending = createMemoryModule(lendingManifest())
  const bus = createBus({ modules: { lending } })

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

  assert.equal(bus.isSealed(), true)
  assert.deepEqual(bus.moduleNames(), ['lending'])
  assert.equal(bus.ports('lending'), lending)
  const handlers = bus.handlersFor('BookPlacedOnHold')
  assert.deepEqual(
    handlers.map((handler) => handler.handlerId),
    ['hold-handler'],
  )
  assert.ok(Object.isFrozen(handlers))
  assert.ok(Object.isFrozen(handlers[0]))
  const unknown = bus.handlersFor('Unknown')
  assert.deepEqual(unknown, [])
  assert.ok(Object.isFrozen(unknown))
})

test('seal lists missing, extra and duplicate handlers', () => {
  const lending = createMemoryModule({
    publishes: { patron: ['BookPlacedOnHold'] },
    handles: { book: ['BookPlacedOnHold', 'BookHoldCanceled'] },
  })
  const bus = createBus({ modules: { lending } })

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
  const lending = createMemoryModule(lendingManifest())
  const bus = createBus({ modules: { lending } })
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
  const lending = createMemoryModule(lendingManifest())
  const bus = createBus({ modules: { lending } })
  const publish = bus.publisherFor('lending', 'patron')
  const event = makeEvent('BookPlacedOnHold')

  publish(event)

  const stored = lending.outbox.stored()
  assert.equal(stored.length, 1)
  const row = stored[0]
  assert.ok(row !== undefined)
  assert.equal(row.seq, 1)
  assert.deepEqual(row.event, event)
  assert.deepEqual(row.attempts, {})
  assert.deepEqual(row.publisher, { module: 'lending', component: 'patron' })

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
  assert.equal(lending.outbox.stored().length, 1)
})

test('handlersFor, moduleNames and ports throw before seal', () => {
  const lending = createMemoryModule(lendingManifest())
  const bus = createBus({ modules: { lending } })
  const notSealed = (error: unknown) =>
    error instanceof Error && error.message === 'bus is not sealed'

  assert.equal(bus.isSealed(), false)
  assert.throws(() => bus.handlersFor('BookPlacedOnHold'), notSealed)
  assert.throws(() => bus.moduleNames(), notSealed)
  assert.throws(() => bus.ports('lending'), notSealed)
})

test('createDispatcher refuses an unsealed bus and marks nothing sent', () => {
  const lending = createMemoryModule(lendingManifest())
  const event = makeEvent('BookPlacedOnHold', 'event-1')
  lending.outbox.append({
    event,
    publisher: { module: 'lending', component: 'patron' },
  })
  const bus = createBus({ modules: { lending } })
  const notSealed = (error: unknown) =>
    error instanceof Error && error.message === 'bus is not sealed'

  assert.throws(
    () => createDispatcher({ bus, clock: new FakeClock(), maxAttempts: 5 }),
    notSealed,
  )
  assert.equal(lending.outbox.isSent('event-1'), false)
})

test('a seal() that throws leaves the bus unsealed', () => {
  const lending = createMemoryModule(lendingManifest())
  const bus = createBus({ modules: { lending } })

  assert.throws(() => bus.seal(), WiringError)
  assert.equal(bus.isSealed(), false)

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
  assert.equal(bus.isSealed(), true)
})

test('seal rejects the same registration twice', () => {
  const lending = createMemoryModule({
    publishes: {},
    handles: { book: ['BookPlacedOnHold'] },
  })
  const bus = createBus({ modules: { lending } })
  const registration = {
    module: 'lending',
    component: 'book',
    type: 'BookPlacedOnHold',
  }
  bus.subscribe({ ...registration, handlerId: 'first' }, () => {})
  bus.subscribe({ ...registration, handlerId: 'second' }, () => {})

  assert.throws(
    () => bus.seal(),
    (error: unknown) => {
      assert.ok(error instanceof WiringError)
      assert.deepEqual(error.problems, [
        'duplicate registration: BookPlacedOnHold -> book (lending)',
      ])
      return true
    },
  )
})

test('seal rejects a handler for an unknown module', () => {
  const lending = createMemoryModule()
  const bus = createBus({ modules: { lending } })
  bus.subscribe(
    {
      handlerId: 'ghost',
      module: 'ghost',
      component: 'book',
      type: 'BookPlacedOnHold',
    },
    () => {},
  )

  assert.throws(
    () => bus.seal(),
    (error: unknown) => {
      assert.ok(error instanceof WiringError)
      assert.deepEqual(error.problems, ['unknown module: ghost'])
      return true
    },
  )
})

test('seal reports every missing port', () => {
  const modules: Record<string, ModulePorts> = {
    lending: {} as unknown as ModulePorts,
  }
  const bus = createBus({ modules })

  assert.throws(
    () => bus.seal(),
    (error: unknown) => {
      assert.ok(error instanceof WiringError)
      assert.deepEqual(error.problems, [
        'missing port: manifest (lending)',
        'missing port: outbox (lending)',
        'missing port: receipts (lending)',
        'missing port: transaction (lending)',
      ])
      return true
    },
  )
})

test('publisherFor treats constructor as an ordinary unknown name', () => {
  const lending = createMemoryModule(lendingManifest())
  const bus = createBus({ modules: { lending } })
  const publishModule = bus.publisherFor('constructor', 'patron')
  const publishComponent = bus.publisherFor('lending', 'constructor')

  assert.throws(
    () => publishModule(makeEvent('BookPlacedOnHold')),
    (error: unknown) => {
      assert.ok(error instanceof PublisherError)
      assert.equal(
        error.message,
        'patron (constructor) may not publish BookPlacedOnHold',
      )
      return true
    },
  )
  assert.throws(
    () => publishComponent(makeEvent('BookPlacedOnHold')),
    (error: unknown) => error instanceof PublisherError,
  )
  assert.equal(lending.outbox.stored().length, 0)
})

test('ports and handlersFor treat constructor as an ordinary unknown name', () => {
  const lending = createMemoryModule(lendingManifest())
  const bus = createBus({ modules: { lending } })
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

  assert.throws(
    () => bus.ports('constructor'),
    (error: unknown) =>
      error instanceof Error && error.message === 'unknown module: constructor',
  )
  assert.deepEqual(bus.handlersFor('constructor'), [])
})

// Lead review: the bus copies the modules map, so a module added to the caller's map after
// createBus is not seen, and seal() has checked every module the bus will ever use.
test('a module added to the caller map after createBus is not seen', () => {
  const modules: Record<string, ModulePorts> = {
    lending: createMemoryModule({ publishes: {}, handles: {} }),
  }
  const bus = createBus({ modules })
  modules.catalogue = createMemoryModule({ publishes: {}, handles: {} })
  bus.seal()

  assert.deepEqual(bus.moduleNames(), ['lending'])
  assert.throws(() => bus.ports('catalogue'), /unknown module: catalogue/)
})
