import assert from 'node:assert/strict'
import test from 'node:test'
import { observe } from './observe.mjs'

test('observations reject mixed revisions even if a backend claims a successful command', async () => {
  const sha = 'a'.repeat(40)
  const version = '12345678-1234-1234-1234-123456789abc'
  async function send(url) {
    if (url.endsWith('/session')) return new Response(null, { status: 303, headers: { 'set-cookie': '__Host-library=' + 'f'.repeat(64) + '; Secure; HttpOnly' } })
    return Response.json({}, { status: 201, headers: { 'x-library-worker-version': version, 'x-library-release': 'e'.repeat(40) } })
  }
  await assert.rejects(observe('https://library.example.workers.dev', sha, version, send), /stale backend revision/)
})
