// S22: the daily sheet follows the patron events. Holds: active, then canceled, expired or
// checked out; checkouts: checked out, then returned or overdue. Marking a checkout overdue
// records the registration once (F5). Events no command produces yet (checkout, return, expiry,
// overdue: P4 and P5) are published here directly, as the patron component will publish them.
import assert from 'node:assert/strict'
import test from 'node:test'

import { createBus, createDispatcher, newEvent, noFlowRecorder } from '../../src/commons/index.ts'
import { createLending, openLending } from '../../src/lending/index.ts'
import { bookId, patronId } from '../support/library.ts'
import { FakeClock } from '../support/memory.ts'

const COPY = bookId('copy-1')
const ANN = patronId('patron-ann')
const BOB = patronId('patron-bob')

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
            correlationId: 'sheet-test',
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

test('S22: a placed hold is an active row with its end', () => {
  const sheet = openSheet()
  sheet.publish('BookPlacedOnHold', { ...HOLD, patronId: ANN, till: 5_000_000 })
  assert.deepEqual(sheet.lending.sheetHolds(), [{ ...HOLD, patronId: ANN, till: 5_000_000, status: 'Active' }])
})

test('S22: a canceled hold is canceled, and only that patron\'s row changes', () => {
  const sheet = openSheet()
  sheet.publish('BookPlacedOnHold', { ...HOLD, patronId: ANN, till: 5_000_000 })
  sheet.publish('BookPlacedOnHold', { ...HOLD, patronId: BOB, till: 5_000_000 })
  sheet.publish('BookHoldCanceled', { ...HOLD, patronId: BOB, reason: 'duplicate' })
  assert.deepEqual(sheet.lending.sheetHolds(), [
    { ...HOLD, patronId: ANN, till: 5_000_000, status: 'Active' },
    { ...HOLD, patronId: BOB, till: 5_000_000, status: 'Canceled' },
  ])
})

test('S22: an expired hold is expired', () => {
  const sheet = openSheet()
  sheet.publish('BookPlacedOnHold', { ...HOLD, patronId: ANN, till: 5_000_000 })
  sheet.publish('BookHoldExpired', { ...HOLD, patronId: ANN })
  assert.deepEqual(sheet.lending.sheetHolds(), [{ ...HOLD, patronId: ANN, till: 5_000_000, status: 'Expired' }])
})

test('S22: a checkout closes the hold as checked out and opens a checkout row', () => {
  const sheet = openSheet()
  sheet.publish('BookPlacedOnHold', { ...HOLD, patronId: ANN, till: 5_000_000 })
  sheet.publish('BookCheckedOut', { ...HOLD, patronId: ANN })
  assert.deepEqual(sheet.lending.sheetHolds(), [{ ...HOLD, patronId: ANN, till: 5_000_000, status: 'CheckedOut' }])
  assert.deepEqual(sheet.lending.sheetCheckouts(), [{ ...HOLD, patronId: ANN, status: 'CheckedOut' }])
})

test('S22: a returned checkout is returned', () => {
  const sheet = openSheet()
  sheet.publish('BookCheckedOut', { ...HOLD, patronId: ANN })
  sheet.publish('BookReturned', { ...HOLD, patronId: ANN })
  assert.deepEqual(sheet.lending.sheetCheckouts(), [{ ...HOLD, patronId: ANN, status: 'Returned' }])
})

test('S22/F5: an overdue checkout is marked once; a second registration changes nothing', () => {
  const sheet = openSheet()
  sheet.publish('BookCheckedOut', { ...HOLD, patronId: ANN })
  sheet.publish('OverdueCheckoutRegistered', { ...HOLD, patronId: ANN })
  sheet.publish('OverdueCheckoutRegistered', { ...HOLD, patronId: ANN })
  assert.deepEqual(sheet.lending.sheetCheckouts(), [{ ...HOLD, patronId: ANN, status: 'Overdue' }])
})

test('S22/F4: an event for a hold the sheet does not have changes nothing', () => {
  const sheet = openSheet()
  sheet.publish('BookHoldCanceled', { ...HOLD, patronId: ANN, reason: 'patron' })
  sheet.publish('BookReturned', { ...HOLD, patronId: ANN })
  assert.deepEqual(sheet.lending.sheetHolds(), [])
  assert.deepEqual(sheet.lending.sheetCheckouts(), [])
})
