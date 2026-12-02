import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { policyCases as gateCases } from './test-support/policy-cases.ts'

import { configuredClones } from './engine/clones.ts'
import { loadRepositoryConfig } from './repository-config.ts'
import * as legacyG6Clones from './g6-clones.ts'
import { type CloneException } from './g6-clones.ts'

const { library } = loadRepositoryConfig(path.resolve(import.meta.dirname, '../..'))
const candidate = configuredClones(library)
const cases = gateCases(import.meta.filename)
const test = cases.test
const temporary = cases.temporary
const checkClones = cases.entry(legacyG6Clones.checkClones, candidate.checkClones)
const findClones = cases.entry(legacyG6Clones.findClones, candidate.findClones)
const loadCloneExceptions = cases.entry(legacyG6Clones.loadCloneExceptions)

const fixtures = path.join(import.meta.dirname, 'fixtures/g6')

function fixture(name: string): { root: string; base: string } {
  return { root: path.join(fixtures, name), base: path.join(fixtures, name) }
}

test('a copy with every name and literal changed is a clone, reported with both places', () => {
  const { root, base } = fixture('renamed-copy')
  const violations = checkClones([root], base, [], '2026-11-27')
  assert.equal(violations.length, 1)
  const [violation] = violations
  assert.ok(violation)
  assert.equal(violation.file, 'invoices.ts')
  assert.match(violation.message, /tokens \(lines 2-13\) repeat in orders\.ts:1-12; give them one home \(clone [0-9a-f]{8}\)$/)
})

test('a copy inside one file is a clone', () => {
  const { root, base } = fixture('within-file')
  const clones = findClones([root], base)
  assert.equal(clones.length, 1)
  const [clone] = clones
  assert.ok(clone)
  assert.equal(clone.first.file, 'totals.ts')
  assert.equal(clone.second.file, 'totals.ts')
  assert.ok(clone.first.endLine < clone.second.startLine)
})

test('identical import lists are not clones', () => {
  const { root, base } = fixture('imports-only')
  assert.deepEqual(findClones([root], base), [])
})

test('short functions of the same shape are below the threshold', () => {
  const { root, base } = fixture('below-threshold')
  assert.deepEqual(findClones([root], base), [])
})

test('an exception waives its one clone; an expired one fails by itself (D13)', () => {
  const { root, base } = fixture('renamed-copy')
  const [clone] = findClones([root], base)
  assert.ok(clone)
  const exception: CloneException = {
    files: ['orders.ts', 'invoices.ts'],
    fingerprint: clone.fingerprint,
    owner: 'Owner',
    rationale: 'fixture',
    expires: '2026-12-31',
  }
  assert.deepEqual(checkClones([root], base, [exception], '2026-11-27'), [])

  const expired = checkClones([root], base, [exception], '2027-01-01')
  assert.equal(expired.length, 2)
  assert.ok(expired.some((violation) => violation.message.startsWith('clone exception expired on 2026-12-31')))
  assert.ok(expired.some((violation) => violation.message.includes('give them one home')))
})

// Review S-15: an exception names one clone, so a later copy between the same files still fails.
test('a second clone between two files with an exception still fails', () => {
  const { root, base } = fixture('two-clones')
  const clones = findClones([root], base)
  assert.equal(clones.length, 2)
  const [waived] = clones
  assert.ok(waived)
  const exception: CloneException = {
    files: ['first.ts', 'second.ts'],
    fingerprint: waived.fingerprint,
    owner: 'Owner',
    rationale: 'fixture',
    expires: '2026-12-31',
  }
  const violations = checkClones([root], base, [exception], '2026-11-27')
  assert.equal(violations.length, 1)
  assert.ok(violations.every((violation) => violation.message.includes('give them one home')))
})

test('an exception that matches no clone fails, so the list cannot go stale', () => {
  const { root, base } = fixture('below-threshold')
  const exception: CloneException = {
    files: ['a.ts', 'b.ts'],
    fingerprint: '0badc0de',
    owner: 'Owner',
    rationale: 'fixture',
    expires: '2026-12-31',
  }
  const [violation] = checkClones([root], base, [exception], '2026-11-27')
  assert.ok(violation)
  assert.match(violation.message, /^clone exception 0badc0de matches no clone any more/)
})

test('an exception without owner, rationale or a dated expiry is refused', () => {
  const file = path.join(temporary('g6-'), 'duplicates-baseline.json')
  writeFileSync(file, JSON.stringify([{ files: ['a.ts', 'b.ts'], owner: 'Owner', rationale: 'x', fingerprint: '0badc0de', expires: 'soon' }]))
  assert.throws(() => loadCloneExceptions(file), /exception 0 needs files \(two paths\), fingerprint, owner, rationale and expires/)
})

test('a missing exceptions file means no exceptions', () => {
  assert.deepEqual(loadCloneExceptions(path.join(fixtures, 'no-such-file.json')), [])
})

cases.verifyInventory()
