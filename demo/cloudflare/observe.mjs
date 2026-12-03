// V-9: run from the checked-out release. stdout is safe to archive; visitor tokens stay in memory.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { compareFlow, loadFlows, readFlowLog } from '../../tools/verify/flows.ts'

const contracts = new Map(loadFlows(fileURLToPath(new URL('../../docs/architecture/', import.meta.url)))
  .map(({ contract }) => [contract.flow, contract]))

export function observedReceipt(receipt, name, status) {
  assert.equal(receipt?.status, status, name + ' did not complete')
  const records = readFlowLog(receipt.messages.map(record => JSON.stringify(record)).join('\n') + '\n', name + '.jsonl')
  assert.deepEqual(compareFlow(contracts.get(name), records, 'full'), [], name + ' diverged from the release diagram')
  // Publication equality is the evidence. Replace per-session identifiers before retaining it.
  const publications = new Map()
  return records.map(record => {
    if (record.publication === null) return record
    if (!publications.has(record.publication)) publications.set(record.publication, 'publication-' + (publications.size + 1))
    return { ...record, publication: publications.get(record.publication) }
  })
}

export async function observe(origin, sha, version, send = fetch) {
  const target = new URL(origin)
  assert.ok(target.origin === origin && target.protocol === 'https:' && target.hostname.endsWith('.workers.dev'))
  assert.match(sha, /^[a-f0-9]{40}$/)
  assert.match(version, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/)
  const session = await send(origin + '/session', { method: 'POST', headers: { origin }, redirect: 'manual', signal: AbortSignal.timeout(10_000) })
  assert.equal(session.status, 303, 'could not open observation session')
  const cookie = (session.headers.get('set-cookie') || '').split(';')[0]
  assert.ok(/^__Host-library=[a-f0-9]{64}$/.test(cookie), 'admission did not return a session')
  const backends = {}
  for (const [backend, label] of [['node', 'Node'], ['dotnet', 'C# / .NET']]) {
    async function call(path, status, data) {
      const response = await send(origin + '/api/' + backend + path, { method: data ? 'POST' : 'GET',
        headers: { origin, cookie, 'content-type': 'application/json' }, body: data && JSON.stringify(data), redirect: 'error', signal: AbortSignal.timeout(45_000) })
      assert.equal(response.status, status, backend + ' ' + path + ' failed')
      assert.equal(response.headers.get('x-library-release'), sha, 'stale backend revision')
      assert.equal(response.headers.get('x-library-worker-version'), version, 'unexpected edge deployment')
      return response
    }
    const copy = await (await call('/demo/copies', 201, { isbn: '0321125215', libraryBranchId: 'west' })).json()
    const sample = await (await call('/demo/sample', 200)).json()
    assert.equal(sample.backend, label)
    assert.equal(sample.bookId, copy.bookId)
    await call('/profiles/' + sample.patronId + '/holds', 200, { bookId: copy.bookId, libraryBranchId: 'west', numberOfDays: 2 })
    const after = await (await call('/demo/sample', 200)).json()
    const sheet = await (await call('/demo/sheet', 200)).json()
    assert.deepEqual(after.state, { patronHolds: 1, available: false, heldByPatron: true, sheet: 'Active' })
    assert.deepEqual(sheet.rows, [{ bookId: copy.bookId, patronId: sample.patronId, libraryBranchId: 'west', status: 'Active' }])
    const duplicate = await (await call('/demo/duplicate-hold', 200, {})).json()
    assert.deepEqual(duplicate.state, { heldByFirst: true, heldBySecond: false, firstHolds: 1, secondHolds: 0, firstSheet: 'Active', secondSheet: 'Canceled' })
    backends[backend] = {
      'duplicate-hold': observedReceipt(duplicate, 'duplicate-hold', 200),
      compensation: duplicate.state,
      'add-book-instance': observedReceipt(after.copyReceipt, 'add-book-instance', 201),
      'place-on-hold': observedReceipt(after.receipt, 'place-on-hold', 200),
      state: after.state,
    }
  }
  return { origin, release: sha, workerVersion: version, observedAt: new Date().toISOString(), backends }
}

if (import.meta.main) {
  const [, , origin, sha, version] = process.argv
  console.log(JSON.stringify(await observe(origin, sha, version), null, 2))
}
