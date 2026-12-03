import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { admit } from './admission.mjs'
import { gateway } from './gateway.mjs'

const origin = 'https://library.example'
function setup() {
  const state = {}
  const seen = []
  function namespace(backend) {
    return { getByName(key) { return { async extend() {}, fetch(request) {
      seen.push({ backend, key, request })
      return new Response('ok')
    } } } }
  }
  const env = {
    PILOT_OPEN: 'yes', VERSION: { id: 'release-id' }, DEMO_HOST: 'library.example',
    NODE: namespace('node'), DOTNET: namespace('dotnet'),
    SESSIONS: { getByName: () => ({ access: (key, op) => admit(state, key, op, Date.now()) }) },
  }
  const get = (path, headers) => gateway(new Request(origin + path, { headers }), env)
  const post = (path, headers = {}, body) => gateway(new Request(origin + path, { method: 'POST', headers: { origin, ...headers }, body }), env)
  return { env, seen, get, post }
}

test('visitors and backend bindings stay distinct; forwarding omits browser secrets', async () => {
  const { get, post, seen } = setup()
  const visit = await post('/session')
  assert.equal(visit.status, 303)
  assert.equal(visit.headers.get('location'), '/library')
  assert.match(visit.headers.get('set-cookie'), /^__Host-library=[a-f0-9]{64}; Secure; HttpOnly; SameSite=Strict; Path=\//)
  const cookie = visit.headers.get('set-cookie').split(';')[0]
  const second = (await post('/session')).headers.get('set-cookie').split(';')[0]
  assert.equal((await post('/session')).status, 429)
  await post('/api/node/demo/books', { cookie, authorization: 'visitor-only', 'x-lease-until': '10000000000000' }, '{}')
  await get('/api/dotnet/demo/events', { cookie, 'last-event-id': '2' })
  await get('/api/node/demo/sample', { cookie: second })
  assert.deepEqual(seen.map(call => call.backend), ['node', 'dotnet', 'node'])
  assert.equal(seen[0].key, seen[1].key)
  assert.notEqual(seen[0].key, seen[2].key)
  assert.notEqual('__Host-library=' + seen[0].key, cookie)
  assert.equal(seen[0].request.headers.get('cookie'), null)
  assert.equal(seen[0].request.headers.get('authorization'), null)
  assert.notEqual(seen[0].request.headers.get('x-lease-until'), '10000000000000')
  assert.equal(seen[1].request.headers.get('last-event-id'), '2')
  assert.equal(seen[0].request.url, 'http://container/demo/books')
})

test('closed pilot, foreign origins, missing or duplicate cookies, invalid routes, and large bodies never start containers', async () => {
  const { env, get, post, seen } = setup()
  assert.equal((await get('/')).status, 200)
  assert.equal((await post('/session', { origin: 'https://other.invalid' })).status, 403)
  assert.equal((await get('/api/node/demo/sample')).status, 401)
  const cookie = (await post('/session')).headers.get('set-cookie').split(';')[0]
  assert.equal((await get('/api/node/demo/sample', { cookie: cookie + '; ' + cookie })).status, 401)
  assert.equal((await get('/api/node/demo/sample', { cookie, host: 'other.invalid' })).status, 403)
  assert.equal((await get('/api/node/demo/events', { cookie, 'last-event-id': '-1' })).status, 400)
  assert.equal((await get('/api/node/demo/sample?other=true', { cookie })).status, 404)
  assert.equal((await post('/api/node/demo/events', { cookie })).status, 404)
  assert.equal((await post('/api/node/demo/books', { cookie }, 'x'.repeat(65_537))).status, 413)
  env.PILOT_OPEN = 'no'
  assert.equal((await get('/api/node/demo/sample', { cookie })).status, 503)
  assert.equal(seen.length, 0)
})

test('the public asset aliases serve the two staged HTML files with no canonical redirect', async () => {
  const { env, get } = setup()
  const config = JSON.parse(readFileSync(new URL('./wrangler.example.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''))
  assert.equal(config.assets.html_handling, 'none')
  const seen = []
  env.ASSETS = { async fetch(input) {
    const file = new URL(input).pathname.slice(1)
    seen.push(file)
    return new Response(readFileSync(new URL('../' + file, import.meta.url)), { headers: { 'content-type': 'text/html' } })
  } }
  for (const [path, title] of [['/library', /Library/], ['/replay', /hold/i]]) {
    const page = await get(path)
    assert.equal(page.status, 200)
    assert.equal(page.headers.get('content-type'), 'text/html')
    assert.match(await page.text(), title)
  }
  assert.deepEqual(seen, ['live-hold.html', 'duplicate-hold.html'])
})
