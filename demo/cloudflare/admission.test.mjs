import assert from 'node:assert/strict'
import test from 'node:test'
import { admit, idleDuration, leaseDuration } from './admission.mjs'

test('two visitors can switch ports independently and a third must wait', () => {
  const state = {}
  assert.equal(admit(state, 'a', 'open', 0).status, 201)
  assert.equal(admit(state, 'b', 'open', 0).status, 201)
  assert.equal(admit(state, 'c', 'open', 0).status, 429)
  assert.equal(admit(state, 'c', 'request', 0).status, 401)
  assert.equal(admit(state, 'b', 'request', 30_000).status, 200)
  assert.equal(admit(state, 'a', 'stream', 60_000).until, idleDuration)
  assert.equal(admit(state, 'a', 'request', idleDuration).status, 401)
  assert.equal(admit(state, 'c', 'open', idleDuration).status, 201)
  assert.equal(admit(state, 'b', 'request', idleDuration).status, 200)
})

test('activity cannot extend absolute expiry and stream reconnects use the same request quota', () => {
  const state = {}
  admit(state, 'visitor', 'open', 0)
  for (let n = 0; n < 30; n++) assert.equal(admit(state, 'visitor', 'stream', 0).status, 200)
  assert.equal(admit(state, 'visitor', 'request', 0).status, 429)
  for (let now = 60_000; now < leaseDuration; now += 60_000) {
    assert.equal(admit(state, 'visitor', 'request', now).until, Math.min(leaseDuration, now + idleDuration))
  }
  assert.equal(admit(state, 'visitor', 'request', leaseDuration).status, 401)
})

test('daily admissions survive idle expiry and a UTC date rollover preserves active visits', () => {
  const state = {}
  const midnight = 86_400_000
  for (let n = 0; n < 11; n++) assert.equal(admit(state, String(n), 'open', n * idleDuration).status, 201)
  assert.equal(admit(state, 'last', 'open', midnight - 1).status, 201)
  assert.equal(admit(state, 'extra', 'open', midnight - 1).status, 429)
  assert.equal(admit(state, 'new', 'open', midnight).status, 201)
  assert.equal(admit(state, 'last', 'request', midnight).status, 200)
  assert.equal(admit(state, 'another', 'open', midnight).status, 429)
})
