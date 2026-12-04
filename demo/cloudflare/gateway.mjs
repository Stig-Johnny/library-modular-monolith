const cookie = '__Host-library'
const live = /^\/api\/(node|dotnet)(\/demo\/(sample|sheet|events|books|copies|patrons|duplicate-hold)|\/profiles\/[a-zA-Z0-9_-]{1,80}\/holds)$/
const landing = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Library demo</title><main><h1>Library demo</h1><p>Try Node and C# with private sample data for ten minutes. Please use fictional information.</p><form method="post" action="/session"><button>Start a private session</button></form><p><a href="/replay">Watch the recorded hold</a></p></main></html>'
const reasons = { 400: 'Invalid request', 401: 'Session expired. Start a new visit.', 403: 'Unexpected origin', 404: 'No such route', 413: 'Request body too large', 429: 'Pilot limit reached. Try again later.', 503: 'The live pilot is closed. The recorded demo is available.' }
export const problem = status => Response.json({ reason: reasons[status] }, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } })

function visitorToken(request) {
  const values = (request.headers.get('cookie') ?? '').split(';').map(value => value.trim()).filter(value => value.startsWith(cookie + '='))
  if (values.length !== 1) return null
  const value = values[0].slice(cookie.length + 1)
  return /^[a-f0-9]{64}$/.test(value) ? value : null
}

const hex = bytes => Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('')
async function digest(token) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))))
}

async function readBody(request) {
  if (!request.body) return new Uint8Array()
  const reader = request.body.getReader()
  let length = 0
  const chunks = []
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.length
    if (length > 65_536) { await reader.cancel(); return null }
    chunks.push(value)
  }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
  return bytes
}

export async function gateway(request, env) {
  const url = new URL(request.url)
  if (url.protocol !== 'https:' || url.host !== env.DEMO_HOST || (request.headers.has('host') && request.headers.get('host') !== url.host)) return problem(403)
  if (url.search) return problem(404)
  const post = request.method === 'POST'
  if (post && request.headers.get('origin') !== url.origin) return problem(403)
  if (!post && request.method !== 'GET') return problem(404)
  if (!post && url.pathname === '/') return new Response(landing, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" } })
  if (!post && (url.pathname === '/replay' || url.pathname === '/library')) {
    const asset = await env.ASSETS.fetch(new URL(url.pathname === '/replay' ? '/duplicate-hold.html' : '/live-hold.html', url.origin))
    const page = new Response(asset.body, asset)
    page.headers.set('content-security-policy', "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; form-action 'self'; base-uri 'none'")
    page.headers.set('referrer-policy', 'no-referrer')
    page.headers.set('x-content-type-options', 'nosniff')
    return page
  }
  if (request.headers.get('sec-fetch-site') === 'cross-site') return problem(403)
  const opening = post && url.pathname === '/session'
  const route = live.exec(url.pathname)
  if (!opening && (!route || (post && ['sheet', 'events'].includes(route[3])) || (!post && !['sample', 'sheet', 'events'].includes(route[3])))) return problem(404)
  if (env.PILOT_OPEN !== 'yes') return problem(503)
  const cursor = request.headers.get('last-event-id')
  if (cursor !== null && !/^\d{1,15}$/.test(cursor)) return problem(400)
  const token = opening ? hex(crypto.getRandomValues(new Uint8Array(32))) : visitorToken(request)
  if (!token) return problem(401)
  const key = await digest(token)
  const session = await env.SESSIONS.getByName('pilot').access(key, opening ? 'open' : route[3] === 'events' ? 'stream' : 'request')
  if (session.status >= 400) return problem(session.status)
  if (opening) {
    return new Response(null, { status: 303, headers: { location: '/library', 'cache-control': 'no-store', 'set-cookie': `${cookie}=${token}; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=600` } })
  }
  const body = post ? await readBody(request) : undefined
  if (body === null) return problem(413)
  const headers = { 'x-lease-until': String(session.until) }
  if (post) headers['content-type'] = 'application/json'
  if (cursor) headers['last-event-id'] = cursor
  const backend = route[1] === 'node' ? env.NODE : env.DOTNET
  if (route[3] !== 'events') {
    // Keep an already-started peer available on backend switches. The RPC never starts a container.
    const peer = route[1] === 'node' ? env.DOTNET : env.NODE
    await peer.getByName(key).extend(session.until)
  }
  const reply = await backend.getByName(key).fetch(new Request('http://container' + route[2], { method: request.method, headers, body, signal: request.signal }))
  const response = new Response(reply.body, reply)
  response.headers.set('x-library-worker-version', env.VERSION.id)
  response.headers.set('x-library-session-until', String(session.until))
  return response
}
