import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { repositoryStandards } from './fixtures/v7-legacy/all.ts'
import { configuredClones } from './engine/clones.ts'
import { readConfigFile } from './engine/config-data.ts'
import { validateLibraryConfig } from './engine/config.ts'
import { configuredParity } from './engine/parity.ts'
import { checkClones, findClones, type CloneException } from './fixtures/v7-legacy/g6-clones.ts'
import { loadRepositoryConfig } from './repository-config.ts'
import { checkParity } from './fixtures/v7-legacy/test-parity.ts'
import { compareOutcomes } from './test-support/gate-cases.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const { library, parity } = loadRepositoryConfig(repo)
const newsroom = validateLibraryConfig(readConfigFile(import.meta.dirname, 'migration/newsroom-policy.json'))

function inRepository(check: (root: string, write: (file: string, source: string) => void) => void) {
  const root = mkdtempSync(path.join(tmpdir(), 'evidence-'))
  try {
    check(root, (file, source) => {
      const target = path.join(root, file)
      mkdirSync(path.dirname(target), { recursive: true })
      writeFileSync(target, source)
    })
  } finally { rmSync(root, { force: true, recursive: true }) }
}

test('renamed parity roots report unreadable, missing and stale titles in their original phases', () => {
  inRepository((root, write) => {
    const file = 'quality/checks/desk.ts'
    write(file, [
      "test('already ported', () => {})",
      "test('pending port', () => {})",
      'test(`computed ${name}`, () => {})',
      "test.todo('unreadable')",
    ].join('\n'))
    const check = configuredParity(newsroom, [
      { title: 'already ported', reason: 'reviewed pending port' },
      { title: 'removed case', reason: 'removed from both ports' },
    ])
    const unreadable = { rule: 'PARITY-unreadable', text: file + ':4: a test form the parity gate cannot read: test.todo' }
    const missing = { rule: 'PARITY-missing', text: file + ':2: no C# test has DisplayName "pending port"' }
    const removed = { rule: 'PARITY-exception', text: 'exception "removed case" matches no Node test: remove it from PARITY_EXCEPTIONS' }
    // A missing managed test tree is optional. Only the unrelated missing title and stale exception fail.
    assert.deepEqual(check(root), { skipped: 1, violations: [unreadable, missing, removed] })
    write('managed/specs/Desk.cs', '[TestMethod(DisplayName = "already ported")]')
    assert.deepEqual(check(root), { skipped: 1, violations: [unreadable, missing, {
      rule: 'PARITY-exception', text: 'exception "already ported" has a C# test: remove it from PARITY_EXCEPTIONS',
    }, removed] })
  })
})

test('removing a single reviewed parity exception reports exactly its original Node title and line', () => {
  const title = 'the contract databases are closed when done'
  const changed = parity.filter(exception => exception.title !== title)
  assert.equal(changed.length, parity.length - 1)
  const result = configuredParity(library, changed)(repo)
  assert.deepEqual(result, { violations: [{ rule: 'PARITY-missing',
    text: 'apps/node/test/commons/sqlite-adapters.test.ts:126: no C# test has DisplayName "' + title + '"' }], skipped: 0 })
  const differences: string[] = []
  assert.throws(() => compareOutcomes('removed parity title', () => checkParity(repo), () => result, differences), /gate results differ/)
  assert.deepEqual(differences, ['removed parity title'])
})

test('both clone readers return the exact real clone objects and live and expired exception findings', () => {
  const candidate = configuredClones(library)
  const settings = repositoryStandards(repo, '2026-12-02')
  assert.deepEqual(candidate.repositoryStandards(repo, settings.today), settings)
  const { cloneRoots, cloneExceptions } = settings
  // The Step 3 baseline pins all nine pairs, owners, rationales, fingerprints and expiry dates.
  const baseline = readFileSync(path.join(repo, 'tools/verify/duplicates-baseline.json'))
  assert.equal(createHash('sha256').update(baseline).digest('hex'),
    '556f595d2d5a296b50f2e2238ed194351df91fdaa97835e0a800585a381c4c7e')
  const original = findClones(cloneRoots, repo)
  assert.deepEqual(candidate.findClones(cloneRoots, repo), original)
  assert.equal(original.length, 9)
  function at(date: string) {
    const expected = checkClones(cloneRoots, repo, cloneExceptions, date)
    assert.deepEqual(candidate.checkClones(cloneRoots, repo, cloneExceptions, date), expected)
    return expected
  }
  assert.deepEqual(at(settings.today), [])
  assert.deepEqual(at('2027-05-28').map(row => row.rule),
    [...cloneExceptions.map(() => 'G6-exception'), ...original.map(() => 'G6-clone')])
})

test('renamed clone roots, exclusions and baseline waive only the matching pair, fingerprint and date', () => {
  inRepository((root, write) => {
    const first = 'product/code/desk/examples/orders.ts'
    const second = 'audit/press/invoices.ts'
    const sources = path.join(import.meta.dirname, 'fixtures/g6/renamed-copy')
    const orders = readFileSync(path.join(sources, 'orders.ts'), 'utf8')
    write(first, orders)
    write(second, readFileSync(path.join(sources, 'invoices.ts'), 'utf8'))
    write('audit/examples/ignored.ts', orders)
    write('audit/generated.test.ts', orders)
    write('other/external.ts', orders)
    const original = findClones([path.join(root, 'product/code/desk'), path.join(root, 'audit/press')], root)
    assert.equal(original.length, 1)
    const [clone] = original
    assert.ok(clone)
    assert.equal(clone.first.file, first)
    assert.equal(clone.second.file, second)
    const exception: CloneException = { files: [second, first], fingerprint: clone.fingerprint,
      owner: 'Desk', rationale: 'reviewed fixture', expires: '2027-01-01' }
    const baseline = 'audit/clones.json'
    const today = '2027-01-01'
    write(baseline, JSON.stringify([exception]))
    const candidate = configuredClones(newsroom)
    const settings = candidate.repositoryStandards(root, today)
    const roots = [path.join(root, 'product/code'), path.join(root, 'audit')]
    assert.deepEqual(settings, { repo: root, cloneRoots: roots, cloneExceptions: [exception], today })
    assert.deepEqual(candidate.findClones(roots, root), original)
    const findings = () => {
      const current = candidate.repositoryStandards(root, today)
      return candidate.checkClones(current.cloneRoots, root, current.cloneExceptions, current.today)
    }
    assert.deepEqual(findings(), [])
    const reported = candidate.checkClones(roots, root, [], today)
    assert.equal(reported.length, 1)
    assert.equal(reported[0]?.rule, 'G6-clone')
    const wrong = clone.fingerprint === '00000000' ? '00000001' : '00000000'
    write(baseline, JSON.stringify([{ ...exception, fingerprint: wrong }]))
    assert.deepEqual(findings(), [{ rule: 'G6-exception', file: second, line: 1,
      message: 'clone exception ' + wrong + ' matches no clone any more; remove it: ' + second + ' and ' + first }, ...reported])
    write(baseline, JSON.stringify([{ ...exception, expires: '2026-12-31' }]))
    assert.deepEqual(findings(), [{ rule: 'G6-exception', file: second, line: 1,
      message: 'clone exception expired on 2026-12-31 (owner Desk): ' + second + ' and ' + first }, ...reported])

    const includeExamples = configuredClones(validateLibraryConfig({ ...newsroom,
      clones: { ...newsroom.clones, excludedDirectories: [] } }))
    assert.ok(includeExamples.findClones(roots, root).some(row =>
      row.first.file === 'audit/examples/ignored.ts' || row.second.file === 'audit/examples/ignored.ts'))
  })
})

test('regular malformed clone baselines preserve the original error class, message and fields', () => {
  inRepository((root, write) => {
    const baseline = 'tools/verify/duplicates-baseline.json'
    const date = '2026-12-02'
    const candidate = configuredClones(library)
    const original = () => repositoryStandards(root, date)
    const configured = () => candidate.repositoryStandards(root, date)
    write(baseline, '[{"files":]')
    assert.throws(() => compareOutcomes('baseline syntax error', original, configured), SyntaxError)
    write(baseline, '[{}]')
    assert.throws(() => compareOutcomes('baseline record shape', original, configured), /exception 0 needs files/)
    write(baseline, '{}')
    assert.throws(() => compareOutcomes('baseline list shape', original, configured), /expected a list of exceptions/)

    write(baseline, '[{"files":["a.ts","b.ts"],"owner":"first","owner":"last","rationale":"reviewed",' +
      '"fingerprint":"0badc0de","expires":"2027-01-01"}]')
    assert.equal(original().cloneExceptions[0]?.owner, 'last')
    assert.throws(configured, /duplicate configuration key: owner/)
  })
})

test('an absent clone baseline is empty and links fail closed', () => {
  inRepository((root, write) => {
    const settings = () => configuredClones(newsroom).repositoryStandards(root, '2026-12-02')
    write('audit/regular.json', '[]')
    const baseline = path.join(root, 'audit/clones.json')
    assert.deepEqual(settings().cloneExceptions, [])
    for (const target of ['regular.json', 'missing.json']) {
      symlinkSync(target, baseline)
      assert.throws(settings, /expected a regular config file under real directories/)
      rmSync(baseline)
    }
    rmSync(path.join(root, 'audit'), { recursive: true, force: true })
    write('other/clones.json', '[]')
    symlinkSync('other', path.join(root, 'audit'), 'dir')
    assert.throws(settings, /expected a regular config file under real directories/)
  })
})
