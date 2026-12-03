import assert from 'node:assert/strict'
import { get } from 'node:http'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { startDemo } from './live-hold.mjs'

const dotnetOrigin = process.env.LIBRARY_TEST_DOTNET_ORIGIN
const backends = dotnetOrigin ? ['Node', 'C# / .NET'] : ['Node']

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
}

test('the served page loads, places a hold and renders a fresh sample through its own buttons', async () => {
  const demo = await startDemo(dotnetOrigin)
  try {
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
