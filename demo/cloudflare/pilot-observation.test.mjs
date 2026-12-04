import assert from 'node:assert/strict'
import test from 'node:test'
import { observeVisitors } from './pilot-observation.mjs'

const first = '__Host-library=' + 'a'.repeat(64)
const second = '__Host-library=' + 'b'.repeat(64)
const sha = 'a'.repeat(40)
const version = '12345678-1234-1234-1234-123456789abc'
const headers = { 'x-library-worker-version': version, 'x-library-release': sha }

function run({ shared = false, staysOpen = false, wrongCursor = false, keepsAccess = false, localTimeout = false, unlimited = false } = {}) {
  let visits = 1
  const holds = new Set()
  const cutoff = new AbortController()
  let requests = 0
  let expired = false
  let ticks = 0
  const clock = {
    streamDeadline: () => cutoff.signal,
    now: () => ++ticks <= 3 ? 0 : staysOpen ? 80_000 : 60_000,
    sleep: async ms => { assert.equal(ms, 65_000); expired = true },
  }
  async function send(url, { headers: request }) {
    if (url.endsWith('/session')) {
      if (++visits > 2) return new Response(null, { status: 429 })
      return new Response(null, { status: 303, headers: { 'set-cookie': second + '; Secure; HttpOnly' } })
    }
    const backend = url.includes('/api/node/') ? 'node' : 'dotnet'
    const identity = visitor => ({ bookId: visitor + '-book', patronId: visitor + '-patron', libraryBranchId: 'west', status: 'Active' })
    if (url.endsWith('/demo/sample')) return Response.json(identity('second'), { headers })
    if (url.endsWith('/holds')) {
      holds.add(backend)
      return new Response(null, { headers })
    }
    if (url.endsWith('/demo/sheet')) {
      if (expired && !keepsAccess) return new Response(null, { status: 401 })
      if (!expired && request.cookie === second && ++requests >= 30 && !unlimited) return new Response(null, { status: 429 })
      const owner = request.cookie === first && !(shared && holds.has(backend)) ? 'first' : 'second'
      return Response.json({ rows: [identity(owner)] }, { headers })
    }
    assert.ok(url.endsWith('/demo/events'))
    const resuming = request['last-event-id'] !== undefined
    if (resuming) assert.equal(request['last-event-id'], '11')
    const chunks = resuming ? ['id: 1', wrongCursor ? '1\n\n' : '2\n\n'] : ['id: 10\n\nid: 12\n\n']
    return new Response(new ReadableStream({
      pull(controller) {
        if (chunks.length) controller.enqueue(new TextEncoder().encode(chunks.shift()))
        else { if (localTimeout) cutoff.abort(); controller.close() }
      },
    }), { headers: { ...headers, 'content-type': 'text/event-stream' } })
  }
  return observeVisitors('https://library-demo.test.workers.dev', send, first, sha, version, clock)
}

test('two visitors keep independent sheets, streams resume at the next event and idle samples expire', async () => {
  const result = await run()
  assert.equal(result.streams.length, 2)
  assert.ok(result.streams.every(stream => stream.seconds === 60 && stream.resumed))
  assert.ok(result.idleVisitorExpired && result.thirdVisitRefused)
})

test('the public observation refuses shared data, late stream cutoff, wrong replay and access after expiry', async () => {
  await assert.rejects(run({ shared: true }), /lost their own hold/)
  await assert.rejects(run({ localTimeout: true }), /observer deadline/)
  await assert.rejects(run({ unlimited: true }), /one-minute request allowance/)
  await assert.rejects(run({ staysOpen: true }), /80 seconds/)
  await assert.rejects(run({ wrongCursor: true }), /resume skipped/)
  await assert.rejects(run({ keepsAccess: true }), /idle visitor retained access/)
})
