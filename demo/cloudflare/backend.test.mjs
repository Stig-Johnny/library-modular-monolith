import assert from 'node:assert/strict'
import test from 'node:test'
import { observedReceipt } from './observe.mjs'
import { serveBackend } from './backend.mjs'

test('the image adapter runs a real private Node sample behind a fixed-port interface', async () => {
  const revision = 'ab'.repeat(20)
  const { server, close } = await serveBackend('node', revision, { port: 0, host: '127.0.0.1' })
  const origin = 'http://127.0.0.1:' + server.address().port
  try {
    const health = await fetch(origin + '/health')
    assert.equal(health.status, 204)
    assert.equal(health.headers.get('x-library-release'), revision)
    assert.equal((await fetch(origin + '/api/dotnet/demo/sample')).status, 404)
    const snapshot = async () => (await fetch(origin + '/demo/sample')).json()
    const sample = await snapshot()
    assert.equal(sample.backend, 'Node')
    assert.equal(sample.hasDotnet, true)
    const hold = await fetch(origin + '/profiles/' + sample.patronId + '/holds', { method: 'POST',
      body: JSON.stringify({ bookId: sample.bookId, libraryBranchId: sample.libraryBranchId, numberOfDays: 2 }) })
    assert.equal(hold.status, 200)
    const after = await snapshot()
    const duplicate = await (await fetch(origin + '/demo/duplicate-hold', { method: 'POST' })).json()
    assert.equal(observedReceipt(duplicate, 'duplicate-hold', 200).length, 12)
    assert.deepEqual(duplicate.state, { heldByFirst: true, heldBySecond: false, firstHolds: 1, secondHolds: 0, firstSheet: 'Active', secondSheet: 'Canceled' })
    assert.deepEqual((await snapshot()).state, after.state)
    assert.equal(after.state.heldByPatron, true)
    assert.deepEqual(after.receipt.differences, [])
    assert.equal(observedReceipt(after.receipt, 'place-on-hold', 200).length, 5)
    const wrong = structuredClone(after.receipt)
    wrong.messages[0].name = 'WrongCommand'
    assert.throws(() => observedReceipt(wrong, 'place-on-hold', 200), /diverged from the release diagram/)
  } finally { await close() }
})
