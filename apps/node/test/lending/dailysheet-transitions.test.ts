// S22/N4: the daily sheet's transitions are one-way. A late event must not reopen a row that a
// later state has already closed.
import assert from 'node:assert/strict'
import test from 'node:test'

import { createBus, createDispatcher, newEvent, noFlowRecorder } from '../../src/commons/index.ts'
import { createLending, openLending } from '../../src/lending/index.ts'
import { bookId, patronId } from '../support/library.ts'
import { FakeClock } from '../support/memory.ts'

const COPY = bookId('copy-1')
const ANN = patronId('patron-ann')

function openSheet(): {
  publish(type: string, payload: Record<string, string | number | null>): void
  lending: ReturnType<typeof createLending>
} {
  const opened = openLending(':memory:')
  const clock = new FakeClock(1_000_000)
  let next = 0
  const ids = { next: (): string => `id-${(next += 1)}` }
  const bus = createBus({ modules: { lending: opened.ports } })
  const lending = createLending({ lending: opened, bus, clock, ids, recorder: noFlowRecorder })
  bus.seal()
  const dispatcher = createDispatcher({ bus, clock, maxAttempts: 5 })
  const publishAsPatron = bus.publisherFor('lending', 'patron')
  return {
    publish(type, payload) {
      opened.ports.transaction(() =>
        publishAsPatron(
          newEvent({
            type,
            aggregateId: String(payload['patronId']),
            payload,
            eventId: ids.next(),
            occurredAt: clock.now(),
            correlationId: 'sheet-transitions-test',
            causationId: null,
          }),
        ),
      )
      while (dispatcher.dispatchOnce() > 0);
      // Review S-1: a handler that throws leaves its row unsent; "nothing changed" must not pass then.
      assert.deepEqual(opened.ports.outbox.due(Number.MAX_SAFE_INTEGER), [])
    },
    lending,
  }
}

const HOLD = { bookId: COPY, libraryBranchId: 'branch-1' }

test('S22/N4: a late expiry does not reopen a checked-out hold', () => {
  const sheet = openSheet()
  sheet.publish('BookPlacedOnHold', { ...HOLD, patronId: ANN, till: 5_000_000 })
  sheet.publish('BookCheckedOut', { ...HOLD, patronId: ANN })
  sheet.publish('BookHoldExpired', { ...HOLD, patronId: ANN })

  assert.deepEqual(sheet.lending.sheetHolds(), [
    { ...HOLD, patronId: ANN, till: 5_000_000, status: 'CheckedOut' },
  ])
})

test('S22/N4: an overdue registration after a return changes nothing', () => {
  const sheet = openSheet()
  sheet.publish('BookCheckedOut', { ...HOLD, patronId: ANN })
  sheet.publish('BookReturned', { ...HOLD, patronId: ANN })
  sheet.publish('OverdueCheckoutRegistered', { ...HOLD, patronId: ANN })

  assert.deepEqual(sheet.lending.sheetCheckouts(), [
    { ...HOLD, patronId: ANN, status: 'Returned' },
  ])
})
