import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { releaseConfig } from './release.mjs'

const template = readFileSync(new URL('./wrangler.example.jsonc', import.meta.url), 'utf8')
const tuple = { account: 'a'.repeat(32), origin: 'https://library-demo.test.workers.dev', revision: 'd'.repeat(40), node: 'sha256:' + 'b'.repeat(64), dotnet: 'sha256:' + 'c'.repeat(64), admission: 'closed' }
test('approved deployment tuple selects exactly two immutable private images and retains the capacity limits', () => {
  const config = releaseConfig(template, tuple)
  assert.equal(config.vars.PILOT_OPEN, 'no')
  assert.throws(() => releaseConfig(template, { ...tuple, admission: 'open' }), /approved image pair/)
  assert.throws(() => releaseConfig(template, { ...tuple, admission: 'open', publicAdmission: 'true' }), /approved image pair/)
  assert.equal(releaseConfig(template, { ...tuple, admission: 'open', publicAdmission: true }).vars.PILOT_OPEN, 'yes')
  assert.equal(releaseConfig(template, { ...tuple, publicAdmission: false }).vars.PILOT_OPEN, 'no')
  assert.equal(config.workers_dev, true)
  assert.equal(config.vars.RELEASE_SHA, tuple.revision)
  assert.deepEqual(config.containers.map(item => [item.max_instances, item.instance_type]), [[2, 'lite'], [2, 'lite']])
  assert.equal(config.containers[0].image, `registry.cloudflare.com/${tuple.account}/library-node@${tuple.node}`)
  assert.equal(config.containers[1].image, `registry.cloudflare.com/${tuple.account}/library-dotnet@${tuple.dotnet}`)
  for (const change of [{ node: 'latest' }, { origin: 'https://other.invalid' }, { admission: 'yes' }, { revision: 'main' }, { dotnet: tuple.node }]) {
    assert.throws(() => releaseConfig(template, { ...tuple, ...change }))
  }
})
