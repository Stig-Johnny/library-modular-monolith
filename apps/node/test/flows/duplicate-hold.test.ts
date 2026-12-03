// Flow: docs/architecture/flows/duplicate-hold.md. Two patrons place a hold while nothing is
// delivered, so both decisions see the copy as available: a duplicate without a race (verification
// README, "Concurrency: two different tests", test 1). The recorder logs the flow (G5) and the test
// compares it with the diagram inline (D45); the final state is asserted as well.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import type { BookId } from '../../src/catalogue/index.ts'
import { createBus, createDispatcher, noFlowRecorder } from '../../src/commons/index.ts'
import { createLending, openLending } from '../../src/lending/index.ts'
import type { PatronId } from '../../src/lending/patron/index.ts'
import type { Library } from '../../src/main.ts'

import { addCopy, DAY, flowDifferences, flowLogFile, openTestLibrary } from '../support/library.ts'

test('S18/S19/F2: after a stale-view duplicate, A holds the book, B holds nothing, and the sheet shows A active and B canceled', () => {
  const { library, clock, flowLogDir } = openTestLibrary({ sharedFlowLogs: true })
  const { copy, first, second } = prepareDuplicate(library)

  library.recordFlow('duplicate-hold')
  placeBothHolds(library, copy, first, second)
  library.drain()

  assert.deepEqual(flowDifferences(flowLogDir, 'duplicate-hold'), [])
  assertCompensated(library, copy, first, second, clock.now() + 3 * DAY)
  library.close()
})

test('S25: a competing SQLite dispatcher gets busy and completes duplicate-hold compensation on retry', () => {
  const { library, clock, flowLogDir } = openTestLibrary({ fileBackedLending: true })
  const lending = openLending(path.join(flowLogDir, 'lending.db'))
  try {
    const { copy, first, second } = prepareDuplicate(library)
    placeBothHolds(library, copy, first, second)
    library.recordFlow('competing-dispatch')
    const log = flowLogFile(flowLogDir, 'competing-dispatch')

    const bus = createBus({ modules: { lending: lending.ports } })
    let busy: unknown
    // The book requests an event id inside the second hold's handler, while it owns the writer.
    const ids = {
      next() {
        try {
          library.drain()
        } catch (error) {
          busy = error
        }
        return 'duplicate-publication'
      },
    }
    createLending({ lending, bus, clock, ids, recorder: noFlowRecorder })
    bus.seal()
    const winner = createDispatcher({ bus, clock, maxAttempts: 5 })
    assert.equal(winner.dispatchOnce(), 4)
    assert.ok(busy instanceof Error && 'errcode' in busy && busy.errcode === 5, String(busy))
    assert.equal(readFileSync(log, 'utf8'), '')
    assert.deepEqual(lending.ports.outbox.due(clock.now()).map(row => row.event.type), ['BookDuplicateHoldFound'])
    assert.equal(library.lending.patronHolds(second).length, 1)

    library.drain()
    assert.match(readFileSync(log, 'utf8'), /BookDuplicateHoldFound/)
    assert.deepEqual(lending.ports.outbox.due(clock.now()), [])
    assertCompensated(library, copy, first, second, clock.now() + 3 * DAY)
  } finally {
    lending.close()
    library.close()
  }
})

function prepareDuplicate(library: Library) {
  const copy = addCopy(library, { isbn: '0321125215', bookType: 'Circulating', libraryBranchId: 'branch-1' })
  library.drain()
  const first = library.lending.createPatron({ patronType: 'Regular' }).patronId
  const second = library.lending.createPatron({ patronType: 'Regular' }).patronId
  library.drain()
  return { copy, first, second }
}

function placeBothHolds(library: Library, copy: BookId, first: PatronId, second: PatronId): void {
  assert.ok(library.lending.placeOnHold({ patronId: first, bookId: copy, holdDays: 3 }).ok)
  assert.ok(library.lending.placeOnHold({ patronId: second, bookId: copy, holdDays: 3 }).ok)
}

function assertCompensated(library: Library, copy: BookId, first: PatronId, second: PatronId, till: number): void {
  // The log has no patron identity, so B's whole publication before A's records the same as A's
  // before B's; this assertion (A holds the book) is what catches that swap (review F6).
  assert.notEqual(library.lending.findBookOnHold(copy, first), null)

  assert.equal(library.lending.findBookOnHold(copy, second), null)
  assert.deepEqual(library.lending.patronHolds(first), [{ bookId: copy, libraryBranchId: 'branch-1', till }])
  assert.deepEqual(library.lending.patronHolds(second), [])
  assert.deepEqual(library.lending.sheetHolds(), [
    { bookId: copy, patronId: first, libraryBranchId: 'branch-1', till, status: 'Active' },
    { bookId: copy, patronId: second, libraryBranchId: 'branch-1', till, status: 'Canceled' },
  ].sort((a, b) => (a.patronId < b.patronId ? -1 : 1)))
}
