import assert from 'node:assert/strict'
import test from 'node:test'
import { SampleContainer } from './container.mjs'

const revision = 'af'.repeat(20)
function setup(response, healthRevision = revision) {
  const calls = []
  const background = []
  let alarm = null
  const container = {
    running: false,
    async setInactivityTimeout(ms) { calls.push(['idle', ms]) },
    start(options) { this.running = true; calls.push(['start', options]) },
    async destroy() { this.running = false },
    getTcpPort(number) { return { async fetch(url, init) {
      calls.push([number, url, init])
      if (url.endsWith('/health')) return new Response(null, { headers: { 'x-library-release': healthRevision } })
      return response()
    } } },
  }
  const ctx = { container, storage: { async getAlarm() { return alarm }, async setAlarm(at) { alarm = at } }, waitUntil(task) { background.push(task) } }
  const target = new SampleContainer(ctx, revision)
  const request = (path, method, until = Date.now() + 10_000) => target.fetch(new Request('http://container' + path, { method, headers: { 'x-lease-until': String(until) } }))
  return { calls, container, target, request, background, clearAlarm() { alarm = null } }
}

test('cold start verifies the serving revision before a mutation and never retries a failed write', async () => {
  const { calls, request, container, target, clearAlarm } = setup(() => { throw new Error('connection lost after write') })
  assert.equal((await request('/demo/books', 'POST', Date.now() - 1)).status, 401)
  assert.equal(calls.length, 0)
  assert.equal((await request('/demo/books', 'POST')).status, 503)
  assert.deepEqual(calls.map(call => call[1]), [undefined, 120_000, 'http://container/health', 'http://container/demo/books'])
  const outgoing = calls.at(-1)[2]
  assert.equal(outgoing.method, 'POST')
  assert.equal(outgoing.headers.has('x-lease-until'), false)
  await target.alarm()
  assert.equal(container.running, true)
  clearAlarm()
  await target.alarm()
  assert.equal(container.running, false)
})

test('a process can become ready after more than thirty fast connection refusals', async () => {
  const { container, request } = setup(() => assert.fail('unexpected stub response'))
  let attempts = 0
  let mutations = 0
  container.getTcpPort = () => ({ async fetch(url) {
    if (url.endsWith('/health')) {
      if (++attempts <= 31) throw new Error('connection refused during cold start')
    } else { mutations++ }
    return new Response(null, { status: 204, headers: { 'x-library-release': revision } })
  } })
  const reply = await request('/demo/books', 'POST', Date.now() + 30_000)
  assert.equal(reply.status, 204)
  assert.equal(attempts, 32)
  assert.equal(mutations, 1)
})

test('one stream may be open per visitor/backend and closing or rejecting it releases the slot', async () => {
  let first = true
  const { request, background } = setup(() => {
    if (first) { first = false; return new Response(null, { status: 429, headers: { 'x-library-release': revision } }) }
    return new Response('id: 1\ndata: example\n\n', { headers: { 'set-cookie': 'backend-secret=x', 'x-library-release': revision } })
  })
  assert.equal((await request('/demo/events', 'GET')).status, 429)
  const stream = await request('/demo/events', 'GET')
  assert.equal((await request('/demo/events', 'GET')).status, 429)
  assert.equal(stream.headers.has('set-cookie'), false)
  assert.equal(stream.headers.get('cache-control'), 'private, no-store')
  assert.match(await stream.text(), /id: 1/)
  await Promise.all(background)
  assert.equal((await request('/demo/events', 'GET')).status, 200)
})

test('an image at another revision never handles a visitor command', async () => {
  const { calls, request } = setup(() => assert.fail('forwarded to stale backend'), 'ba'.repeat(20))
  assert.equal((await request('/demo/books', 'POST')).status, 503)
  assert.deepEqual(calls.filter(call => typeof call[0] === 'number').map(call => call[1]), ['http://container/health'])
})

test('a relocated controller restores the idle timeout before serving a running container', async () => {
  const calls = []
  const ctx = { container: { running: true, setInactivityTimeout: ms => { calls.push(ms) } },
    blockConcurrencyWhile(fn) { calls.push('restore'); return fn() } }
  new SampleContainer(ctx, revision)
  assert.deepEqual(calls, ['restore', 120_000])
})

test('a different image answering after successful readiness cannot supply observed evidence', async () => {
  const { request } = setup(() => new Response('stale result', { headers: { 'x-library-release': 'e'.repeat(40) } }))
  const reply = await request('/demo/books', 'POST')
  assert.equal(reply.status, 503)
  assert.equal(reply.headers.has('x-library-release'), false)
})
