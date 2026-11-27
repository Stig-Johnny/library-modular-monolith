import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'

import { runAll } from './all.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const contractsDir = path.join(repo, 'docs/architecture')
const fixturesDir = path.join(import.meta.dirname, 'fixtures')
const goodSrc = path.join(fixturesDir, 'good/src')

test('A: the good project passes every gate', () => {
  const result = runAll(goodSrc, contractsDir)
  assert.equal(result.exitCode, 0)
  assert.ok(
    result.lines.includes(
      'G1: 0 violation(s); G2: 0 violation(s); G3: 0 violation(s); G4: 0 violation(s)',
    ),
  )
  assert.deepEqual(result.lines.slice(-3), [
    'design vs code: modules 6/6 edges built',
    'design vs code: lending-components 5/16 edges built',
    'design vs code: events 26/26 edges built',
  ])
})

test('B: a broken G2 fixture fails with its message', () => {
  const result = runAll(
    path.join(fixturesDir, 'g2/domain-uses-fs/src'),
    contractsDir,
  )
  assert.equal(result.exitCode, 1)
  assert.ok(
    result.lines.includes(
      'G2 src/catalogue/domain/a.ts:1: built-in not allowed in domain: node:fs',
    ),
  )
})

test('C: a missing src directory is reported, not failed', () => {
  const result = runAll(
    path.join(fixturesDir, 'g2/does-not-exist/src'),
    contractsDir,
  )
  assert.equal(result.exitCode, 0)
  assert.ok(
    result.lines.includes(
      'G1, G2, G3, G4: src/ does not exist yet; nothing to check',
    ),
  )
})

test('F: a broken G3 fixture fails with its message', () => {
  const result = runAll(
    path.join(fixturesDir, 'g3/missing-publish/src'),
    contractsDir,
  )
  assert.equal(result.exitCode, 1)
  assert.ok(
    result.lines.includes(
      'G3 src/catalogue/module.ts:1: manifest misses publish: catalogue -> BookInstanceAddedToCatalogue',
    ),
  )
})

test('D: broken contracts fail before any gate runs', () => {
  const result = runAll(goodSrc, path.join(fixturesDir, 'duplicate-across'))
  assert.equal(result.exitCode, 1)
  assert.ok(result.lines[0].startsWith('contracts: '))
})

test('E: the real repository parses its contracts and passes', () => {
  const result = runAll(path.join(repo, 'src'), contractsDir)
  assert.deepEqual(result.lines, [
    'contracts: 12 parsed',
    // src/ exists since J05 (commons only): every gate passes on it.
    'G1: 0 violation(s); G2: 0 violation(s); G3: 0 violation(s); G4: 0 violation(s)',
    'design vs code: modules 0/6 edges built',
    'design vs code: lending-components 0/16 edges built',
    'design vs code: events 0/26 edges built',
  ])
  assert.equal(result.exitCode, 0)
})
