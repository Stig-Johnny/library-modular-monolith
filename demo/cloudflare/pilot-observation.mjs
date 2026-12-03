import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

export async function openVisit(origin, send) {
  const response = await send(origin + '/session', {
    method: 'POST', headers: { origin }, redirect: 'manual', signal: AbortSignal.timeout(10_000),
  })
  assert.equal(response.status, 303, 'could not open observation session')
  const header = response.headers.get('set-cookie') ?? ''
  const cookie = header.split(';')[0]
  assert.ok(/^__Host-library=[a-f0-9]{64}$/.test(cookie), 'admission did not return a session')
  return cookie
}

// Neither request headers nor visitor identifiers are included in the observed evidence.
export async function observeVisitors(origin, send, first, sha, version, clock = { now: () => performance.now(), sleep: delay }) {
  const second = await openVisit(origin, send)
  assert.ok(first !== second, 'two visits received the same cookie')
  function get(cookie, backend, path, headers = {}, timeout = 45_000) {
    return send(origin + '/api/' + backend + path, {
      headers: { cookie, ...headers }, redirect: 'error', signal: AbortSignal.timeout(timeout),
    })
  }
  async function checked(cookie, backend, path, headers, timeout) {
    const response = await get(cookie, backend, path, headers, timeout)
    assert.equal(response.status, 200, backend + ' ' + path + ' failed')
    assert.equal(response.headers.get('x-library-release'), sha, 'stale backend')
    assert.equal(response.headers.get('x-library-worker-version'), version, 'stale Worker')
    return response
  }
  const backends = ['node', 'dotnet']
  for (const backend of backends) {
    const occupied = await (await checked(first, backend, '/demo/sheet')).json()
    const fresh = await (await checked(second, backend, '/demo/sheet')).json()
    assert.equal(occupied.rows.length, 1, 'first visitor lost the recorded hold')
    assert.equal(fresh.rows.length, 0, 'a hold appeared in the other visitor’s sample')
  }
  const lastUse = clock.now()
  const full = await send(origin + '/session', {
    method: 'POST', headers: { origin }, redirect: 'manual', signal: AbortSignal.timeout(10_000),
  })
  assert.equal(full.status, 429, 'third visit should be refused while both slots are occupied')
  const streams = await Promise.all(backends.map(async backend => {
    const stream = await checked(first, backend, '/demo/events', {}, 80_000)
    assert.match(stream.headers.get('content-type') ?? '', /^text\/event-stream/)
    const reader = stream.body.getReader()
    const start = clock.now()
    const decoder = new TextDecoder()
    let frames = ''
    for (;;) {
      let next
      try { next = await reader.read() } catch { break } // The edge may terminate the transport at the deadline.
      if (next.done) break
      frames += decoder.decode(next.value, { stream: true })
      assert.ok(frames.length <= 64 * 1024, 'unexpected synthetic event volume')
    }
    const seconds = Math.round((clock.now() - start) / 1000)
    assert.ok(seconds >= 50 && seconds <= 72, backend + ' stream ended after ' + seconds + ' seconds')
    const ids = [...frames.matchAll(/^id: (\d+)\r?$/gm)].map(match => Number(match[1]))
    assert.ok(ids.length > 0, backend + ' did not replay the recorded visit')
    const last = ids.at(-1)
    const resumed = await checked(first, backend, '/demo/events', { 'last-event-id': String(last - 1) })
    const resumedReader = resumed.body.getReader()
    let replay = ''
    try {
      while (!/^id: \d+\r?\n/m.test(replay)) {
        const { done, value } = await resumedReader.read()
        if (done) break
        replay += decoder.decode(value, { stream: true })
        assert.ok(replay.length <= 64 * 1024, 'unexpected replay volume')
      }
      assert.equal(Number(/^id: (\d+)\r?\n/m.exec(replay)?.[1]), last, 'resume skipped or duplicated an event')
    } finally { await resumedReader.cancel().catch(() => {}) }
    return { backend, seconds, resumed: true }
  }))
  await clock.sleep(Math.max(0, lastUse + 125_000 - clock.now()))
  for (const backend of backends) {
    const expired = await get(second, backend, '/demo/sheet')
    assert.equal(expired.status, 401, 'idle visitor retained access')
  }
  return { isolatedAcrossBothBackends: true, thirdVisitRefused: true, idleVisitorExpired: true, streams }
}
