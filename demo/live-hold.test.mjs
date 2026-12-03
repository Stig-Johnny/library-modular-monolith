import assert from 'node:assert/strict'
import { get } from 'node:http'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { startDemo } from './live-hold.mjs'
import { eventStream } from './event-stream.mjs'

const dotnetOrigin = process.env.LIBRARY_TEST_DOTNET_ORIGIN
const backends = dotnetOrigin ? ['Node', 'C# / .NET'] : ['Node']

test('a stream stops writing after a client disconnects during replay or publication', () => {
  const events = eventStream()
  let live = 0
  events.response(0).subscribe(() => ++live === 1, () => {})
  events.publish([{ seq: 1 }, { seq: 2 }])
  assert.equal(live, 2)
  let replay = 0
  events.response(0).subscribe(() => ++replay === 1, () => {})
  events.publish([{ seq: 3 }])
  assert.equal(replay, 2)
  events.close()
})

for (const backend of backends) {
  test(backend + ' serves the hold contract and records the full diagram', async () => {
    const demo = await startDemo(dotnetOrigin)
    try {
      const { origin } = demo
      const prefix = backend === 'Node' ? '' : '/api/dotnet'
      const postText = (route, body, source = origin) => fetch(origin + prefix + route, {
        method: 'POST', headers: { origin: source, 'content-type': 'application/json' }, body,
      })
      const post = (route, body) => postText(route, JSON.stringify(body))
      const snapshot = async () => (await fetch(origin + prefix + '/demo/sample')).json()
      const page = await fetch(origin)
      assert.match(page.headers.get('content-type'), /text\/html/)
      assert.match(await page.text(), /Place a hold/)
      const before = await snapshot()
      assert.equal(before.backend, backend)
      assert.equal(before.receipt, null)
      assert.deepEqual(before.state, { patronHolds: 0, available: true, heldByPatron: false, sheet: null })
      const route = '/profiles/' + before.patronId + '/holds'
      const body = { bookId: before.bookId, libraryBranchId: before.libraryBranchId, numberOfDays: 3 }
      const listener = backend === 'Node' ? origin : dotnetOrigin
      assert.equal((await fetch(listener + route, {
        method: 'POST', headers: { origin: 'https://other.invalid' }, body: JSON.stringify(body),
      })).status, 403)
      // Fetch normalizes Host to the URL. Send the actual foreign header over the socket.
      const foreignHostStatus = await new Promise((resolve, reject) => {
        get(listener + '/demo/sample', { headers: { host: 'other.invalid' } }, response => {
          response.resume()
          resolve(response.statusCode)
        }).on('error', reject)
      })
      assert.equal(foreignHostStatus, 403)
      const badJson = await postText(route, '{')
      assert.equal(badJson.status, 400)
      assert.deepEqual(await badJson.json(), { reason: 'body must be a JSON object' })
      const malformed = await post(route, { ...body, surprise: true })
      assert.equal(malformed.status, 400)
      assert.deepEqual(await malformed.json(), { reason: 'unknown field: surprise' })
      assert.deepEqual((await snapshot()).state, before.state)
      const tooLarge = await fetch(listener + route, {
        method: 'POST', headers: { origin: listener }, body: 'é'.repeat(33_000),
      })
      assert.equal(tooLarge.status, 413)
      const oversizedReset = await fetch(listener + '/demo/sample', {
        method: 'POST', headers: { origin: listener }, body: 'é'.repeat(33_000),
      })
      assert.equal(oversizedReset.status, 413)
      assert.equal((await snapshot()).patronId, before.patronId)
      const placed = await post(route, body)
      assert.equal(placed.status, 200)
      assert.equal(await placed.text(), '')
      const after = await snapshot()
      assert.deepEqual(after.receipt.differences, [])
      assert.equal(after.receipt.messages.length, 5)
      assert.deepEqual(after.state, { patronHolds: 1, available: false, heldByPatron: true, sheet: 'Active' })
      const refused = await post(route, body)
      assert.equal(refused.status, 422)
      assert.match((await refused.json()).reason, /book/i)
      const rejected = await snapshot()
      assert.equal(rejected.receipt.status, 422)
      assert.equal(rejected.receipt.differences, null)
      assert.deepEqual(rejected.state, after.state)
      const fresh = await (await post('/demo/sample')).json()
      assert.notEqual(fresh.patronId, before.patronId)
      assert.deepEqual(fresh.state, before.state)
      assert.equal(fresh.receipt, null)
      assert.equal((await post(route, body)).status, 404)
    } finally { await demo.close() }
  })

  test(backend + ' catalogues a title, registers a patron and streams the events leading to the daily sheet', async () => {
    const demo = await startDemo(dotnetOrigin)
    const origin = demo.origin
    const base = origin + (backend === 'Node' ? '/api/node' : '/api/dotnet')
    const post = (route, body) => fetch(base + route, {
      method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body),
    })
    const created = async (route, body) => {
      const response = await post(route, body)
      const result = await response.json()
      assert.equal(response.status, 201, JSON.stringify(result))
      return result
    }
    let stream
    try {
      await post('/demo/sample')
      const book = { isbn: '0201633612', title: 'Design Patterns', author: 'Erich Gamma' }
      const copy = { isbn: book.isbn, libraryBranchId: 'west' }
      assert.equal((await post('/demo/books', { ...book, extra: true })).status, 400)
      const invalid = await post('/demo/patrons', { patronType: 'Invalid' })
      assert.equal(invalid.status, 400)
      assert.deepEqual(await invalid.json(), { reason: 'patron type must be Regular or Researcher' })
      const repeated = await fetch(base + '/demo/patrons', {
        method: 'POST', headers: { origin }, body: '{"patronType":"Invalid","patronType":"Regular"}',
      })
      assert.equal(repeated.status, 201)
      assert.equal((await post('/demo/copies', copy)).status, 404)
      // Start from a fresh stream; the failed lookup was itself a real recorded command.
      await post('/demo/sample')
      stream = await openEvents(base)
      assert.deepEqual(await created('/demo/books', book), { isbn: book.isbn, title: book.title })
      assert.equal((await post('/demo/books', book)).status, 409)
      const { bookId } = await created('/demo/copies', copy)
      const { patronId } = await created('/demo/patrons', { patronType: 'Researcher' })
      assert.deepEqual((await (await fetch(base + '/demo/sample')).json()).copyReceipt.differences, [])
      assert.equal((await post('/profiles/' + patronId + '/holds', { bookId, libraryBranchId: 'west', numberOfDays: 3 })).status, 200)
      const snapshot = await (await fetch(base + '/demo/sample')).json()
      assert.deepEqual(snapshot.receipt.differences, [])
      assert.equal(snapshot.title, book.title)
      const expected = [...snapshot.copyReceipt.messages, ...snapshot.receipt.messages]
      const observed = []
      while (observed.length < expected.length) {
        const event = await stream.next()
        if (['add-book-instance', 'place-on-hold'].includes(event.data.flow)) observed.push(event)
      }
      assert.deepEqual(observed.map(event => event.data), expected)
      assert.equal(new Set(observed.map(event => event.id)).size, expected.length)
      await stream.close()
      stream = await openEvents(base, observed.at(-2).id)
      assert.deepEqual(await stream.next(), observed.at(-1))
      assert.deepEqual(await (await fetch(base + '/demo/sheet')).json(), {
        rows: [{ bookId, patronId, libraryBranchId: 'west', status: 'Active' }],
      })
      await created('/demo/copies', copy)
      assert.equal((await (await fetch(base + '/demo/sample')).json()).receipt, null)
      const selected = await (await fetch(base + '/demo/sample')).json()
      assert.equal((await post('/profiles/' + patronId + '/holds', { bookId: selected.bookId, libraryBranchId: 'west', numberOfDays: 3 })).status, 200)
      await created('/demo/patrons', { patronType: 'Regular' })
      assert.equal((await (await fetch(base + '/demo/sample')).json()).receipt, null)
    } finally { await stream?.close(); await demo.close() }
  })

  test(backend + ' reports a full listener and admits a new stream after disconnection', async () => {
    const demo = await startDemo(dotnetOrigin)
    const endpoint = (backend === 'Node' ? demo.origin : dotnetOrigin) + '/demo/events'
    const gateway = demo.origin + (backend === 'Node' ? '/api/node' : '/api/dotnet') + '/demo/events'
    const readers = []
    try {
      for (let i = 0; i < 16; i++) {
        const response = await fetch(endpoint, { signal: AbortSignal.timeout(10_000) })
        assert.equal(response.status, 200)
        readers.push(response.body.getReader())
      }
      const full = await fetch(gateway)
      assert.equal(full.status, 429)
      assert.deepEqual(await full.json(), { reason: 'Too many event streams' })
      await readers.pop().cancel()
      const deadline = Date.now() + 3000
      let replacement
      do {
        replacement = await fetch(gateway, { signal: AbortSignal.timeout(5000) })
        if (replacement.status !== 429) break
        await replacement.body.cancel()
        await new Promise(resolve => setTimeout(resolve, 20))
      } while (Date.now() < deadline)
      assert.equal(replacement.status, 200)
      await replacement.body.cancel()
    } finally {
      await Promise.all(readers.map(reader => reader.cancel()))
      await demo.close()
    }
  })
}

async function openEvents(base, cursor) {
  const response = await fetch(base + '/demo/events', {
    headers: cursor ? { 'last-event-id': cursor } : {}, signal: AbortSignal.timeout(10_000),
  })
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type'), /text\/event-stream/)
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending = ''
  return {
    async next() {
      for (;;) {
        const boundary = pending.indexOf('\n\n')
        if (boundary < 0) {
          const { done, value } = await reader.read()
          assert.equal(done, false, 'stream ended before its recorded event')
          pending += value
          continue
        }
        const frame = pending.slice(0, boundary)
        pending = pending.slice(boundary + 2)
        if (frame.startsWith(':')) continue
        const id = frame.match(/^id: (\d+)$/m)?.[1]
        assert.ok(id)
        return { id, data: JSON.parse(frame.match(/^data: (.*)$/m)[1]) }
      }
    },
    close() { return reader.cancel() },
  }
}

test('the served page loads, places a hold and renders a fresh sample through its own buttons', async () => {
  const demo = await startDemo(dotnetOrigin)
  try {
    if (dotnetOrigin) {
      const fresh = await fetch(demo.origin + '/api/dotnet/demo/sample', { method: 'POST', headers: { origin: demo.origin } })
      assert.equal(fresh.status, 200)
    }
    const page = await (await fetch(demo.origin)).text()
    class Element {
      children = []
      append(...nodes) { this.children.push(...nodes) }
      replaceChildren() { this.children = [] }
      addEventListener(event, handle) { this[event] = handle }
    }
    const ids = new Map([...page.matchAll(/ id="([^"]+)"/g)].map(([, id]) => [id, new Element()]))
    const el = id => ids.get(id)
    const script = page.match(/<script>([\s\S]+?)<\/script>/)[1]
    await runInNewContext(script, {
      document: { getElementById: el, createElement: () => new Element() },
      fetch: (route, options) => fetch(new URL(route, demo.origin), {
        ...options, headers: { ...options?.headers, origin: demo.origin },
      }),
    })
    assert.equal(el('hold').disabled, false)
    assert.equal(el('heading').textContent, 'Expected messages')
    await el('hold').click()
    assert.equal(el('hold').disabled, true)
    assert.equal(el('heading').textContent, 'Recorded messages')
    assert.equal(el('messages').children.length, 5)
    assert.equal(el('messages').children[0].children[1].textContent, 'Call · POST /profiles/{patronId}/holds')
    assert.equal(el('status').textContent, 'Node · 5 messages match the diagram')
    assert.equal(el('book').textContent, 'Held for this patron')
    assert.equal(el('sheet').textContent, 'Active')
    await el('reset').click()
    assert.equal(el('hold').disabled, false)
    assert.equal(el('heading').textContent, 'Expected messages')
    assert.equal(el('book').textContent, 'Available')
    if (dotnetOrigin) {
      assert.equal(el('backend-choice').hidden, false)
      el('backend').value = 'dotnet'
      await el('backend').change()
      await el('hold').click()
      assert.equal(el('status').textContent, 'C# / .NET · 5 messages match the diagram')
      assert.equal(el('sheet').textContent, 'Active')
      el('backend').value = 'node'
      await el('backend').change()
      assert.equal(el('book').textContent, 'Available')
      assert.equal(el('status').textContent, 'Node · One available copy')
    }
  } finally { await demo.close() }
})
