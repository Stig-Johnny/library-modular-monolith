import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { checkFreshness } from './freshness.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const fixture = path.join(import.meta.dirname, 'fixtures/freshness')
const expected = {
  problems: [
    'docs/bad-date.md: checked_on must be a valid YYYY-MM-DD date',
    'docs/bad-date.md: review_by must be a valid YYYY-MM-DD date',
    'docs/missing-key.md: missing key(s): owner, review_by',
    'docs/reversed.md: review_by is before checked_on',
  ],
  overdue: [{ file: 'AGENTS.md', reviewBy: '2000-01-31' }],
}
const overdueReport = 'FRESHNESS [DOCS-freshness] AGENTS.md: overdue since 2000-01-31 (report only, see the weekly issue)'

test('DOCS-freshness reports partial keys, invalid and reversed dates, and overdue pages', () => {
  assert.deepEqual(checkFreshness(fixture, '2026-12-04'), expected)
  assert.deepEqual(checkFreshness(fixture, '2000-01-31').overdue, [])
})

test('FRESHNESS --fail fails for structural problems and passes for overdue pages', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'docs-freshness-'))
  try {
    cpSync(fixture, root, { recursive: true })
    const verifier = path.join(root, 'tools/verify')
    mkdirSync(verifier, { recursive: true })
    for (const file of ['freshness.ts', 'docs-check.ts', 'diagrams.ts', 'review-dates.ts', 'contracts.ts', 'checked.ts']) {
      cpSync(path.join(import.meta.dirname, file), path.join(verifier, file), { recursive: false })
    }

    const run = (...args: string[]) => spawnSync(process.execPath,
      ['--disallow-code-generation-from-strings', path.join(verifier, 'freshness.ts'), ...args],
      { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
    const report = run()
    assert.equal(report.status, 0, report.stderr)
    assert.deepEqual(report.stdout.trimEnd().split(/\r?\n/), [
      ...expected.problems.map(problem => 'FRESHNESS [DOCS-freshness] ' + problem),
      overdueReport,
      'FRESHNESS: 4 problem(s), 1 overdue page(s) (report-only)',
    ])
    const strict = run('--fail')
    assert.equal(strict.status, 1, strict.stderr)
    assert.equal(strict.stdout, report.stdout)
    const json = run('--json')
    assert.equal(json.status, 0, json.stderr)
    assert.deepEqual(JSON.parse(json.stdout), expected)
    for (const args of [['--unknown'], ['--json', '--fail']]) {
      const misuse = run(...args)
      assert.equal(misuse.status, 2, misuse.stderr)
      assert.equal(misuse.stdout.trimEnd(), 'Usage: node tools/verify/freshness.ts [--fail | --json]')
    }
    for (const file of ['docs/bad-date.md', 'docs/missing-key.md', 'docs/reversed.md']) {
      rmSync(path.join(root, file))
    }
    const late = run('--fail')
    assert.equal(late.status, 0, late.stderr)
    assert.deepEqual(late.stdout.trimEnd().split(/\r?\n/), [
      overdueReport,
      'FRESHNESS: 0 problem(s), 1 overdue page(s) (report-only)',
    ])
    rmSync(path.join(root, 'AGENTS.md'))
    const good = run('--fail')
    assert.equal(good.status, 0, good.stderr)
    assert.equal(good.stdout.trimEnd(), 'FRESHNESS: 0 problem(s), 0 overdue page(s) (report-only)')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('DOCS-freshness finds no structural problems on the real pages', () => {
  assert.deepEqual(checkFreshness(repo).problems, [])
})
