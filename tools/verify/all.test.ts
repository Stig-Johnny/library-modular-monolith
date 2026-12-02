import assert from 'node:assert/strict'
import path from 'node:path'
import { policyCases as gateCases } from './test-support/policy-cases.ts'
import { candidate } from './test-support/node-candidate.ts'

import * as legacyAll from './fixtures/v7-legacy/all.ts'
import { type StandardsOptions } from './all.ts'
import { elementAt } from './checked.ts'

const cases = gateCases(import.meta.filename)
const test = cases.test
const droppedLine = cases.entry(legacyAll.droppedLine)
const parseWithout = cases.entry(legacyAll.parseWithout)
const repositoryStandards = cases.entry(legacyAll.repositoryStandards, candidate.repositoryStandards)
const runAll = cases.entry(legacyAll.runAll, candidate.runAll)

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

/** G6 and G8 on a fixture project: no clone roots, so only G8 reads it. */
function fixtureStandards(project: string): StandardsOptions {
  return { repo: project, cloneRoots: [], cloneExceptions: [], today: '2026-11-30' }
}

test('D52: --without worker drops a worker rule\'s violation and keeps a design rule\'s', () => {
  // The G8 fixture breaks G8-cast-reason (worker) and, outside the source layout, G1-source-layout (design).
  const project = path.join(fixturesDir, 'g8/bad')
  const all = runAll(path.join(project, 'src'), contractsDir, fixtureStandards(project))
  const without = runAll(path.join(project, 'src'), contractsDir, fixtureStandards(project), 'worker')
  const cast = 'G8 src/shop/domain/price.ts:4: a cast (`as`) needs a one-line reason in a comment on the line above'
  const layout = 'G1 src/shop/index.ts:1: file outside the source layout'
  assert.ok(all.lines.includes(cast))
  assert.ok(all.lines.includes(layout))
  assert.equal(all.dropped, 0)
  assert.ok(!without.lines.includes(cast))
  assert.ok(without.lines.includes(layout))
  assert.equal(without.dropped, all.lines.filter((line) => line.startsWith('G8 ')).length)
  assert.deepEqual(without.lines.filter((line) => line.startsWith('G1 ')), all.lines.filter((line) => line.startsWith('G1 ')))
  assert.equal(without.exitCode, 1)
})

test('D52: --without worker takes a worker rule\'s violation out of the exit code', () => {
  const project = path.join(fixturesDir, 'without/worker-only')
  const all = runAll(path.join(project, 'src'), contractsDir, fixtureStandards(project))
  const without = runAll(path.join(project, 'src'), contractsDir, fixtureStandards(project), 'worker')
  assert.ok(all.lines.includes('G8 src/main.ts:3: a cast (`as`) needs a one-line reason in a comment on the line above'))
  assert.equal(all.exitCode, 1)
  assert.equal(without.exitCode, 0)
  assert.equal(without.dropped, 1)
  assert.ok(without.lines.includes('G1: 0 violation(s); G2: 0 violation(s); G3: 0 violation(s); G4: 0 violation(s); G6: 0 violation(s); G8: 0 violation(s)'))
  assert.equal(droppedLine('worker', without.dropped), '--without worker: dropped 1 violation(s) of worker rules')
})

test('D52: the switch takes --without worker or nothing; it cannot turn the design rules off', () => {
  assert.equal(parseWithout([]), null)
  assert.equal(parseWithout(['--without', 'worker']), 'worker')
  assert.throws(() => parseWithout(['--without', 'design']), /usage: node tools\/verify\/all\.ts \[--without worker\]/)
  assert.throws(() => parseWithout(['--without']), /usage/)
})

cases.verifyInventory()
