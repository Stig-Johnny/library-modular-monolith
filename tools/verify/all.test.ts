import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'

import { repositoryStandards, runAll } from './all.ts'
import { elementAt } from './checked.ts'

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
  assert.ok(elementAt(result.lines, 0).startsWith('contracts: '))
})

test('E: the real repository parses its contracts and passes', () => {
  const result = runAll(path.join(repo, 'apps/node/src'), contractsDir, repositoryStandards(repo, '2026-11-27'))
  // J06: the real src/ grows job by job, so the built counts move. Every gate must still pass,
  // and each contract is reported with its full number of edges.
  assert.deepEqual(result.lines.slice(0, 2), [
    'contracts: 12 parsed',
    'G1: 0 violation(s); G2: 0 violation(s); G3: 0 violation(s); G4: 0 violation(s); G6: 0 violation(s); G8: 0 violation(s)',
  ])
  const design = result.lines.slice(2)
  assert.equal(design.length, 3)
  const totals = ['modules', 'lending-components', 'events'].map((name, index) => {
    const match = new RegExp('^design vs code: ' + name + ' (\\d+)/(\\d+) edges built$').exec(elementAt(design, index))
    assert.ok(match, design[index])
    assert.ok(Number(match[1]) <= Number(match[2]))
    return Number(match[2])
  })
  assert.deepEqual(totals, [6, 16, 26])
  assert.equal(result.exitCode, 0)
})
