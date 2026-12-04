import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { checkDiagrams } from './diagrams.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const fixture = path.join(import.meta.dirname, 'fixtures/diagrams')
const broken = 'docs/architecture/broken.md'
const expected = {
  problems: [
    '7: expected a known Mermaid diagram type',
    '6: missing contract or illustrative marker',
    '12: expected %% illustrative: owner=<role>; checked_on=YYYY-MM-DD; review_by=YYYY-MM-DD',
    '17: owner must be lead or owner',
    '22: checked_on must be a valid YYYY-MM-DD date',
    '27: review_by must be a valid YYYY-MM-DD date',
    '32: review_by is before checked_on',
    '37: review_by must be within 90 days of checked_on',
    '43: diagram has both contract and illustrative markers',
    '47: contract is outside the gated tree or is not recognized by the contract reader',
    '56: unsupported line: A -- invalid edge --> B',
    '59: unclosed Mermaid fence',
    '62: duplicate illustrative marker',
  ].map(problem => `${broken}:${problem}`),
  overdue: [{ file: 'PRINCIPLES.md', line: 10, reviewBy: '2000-03-31' }],
}

test('DOCS-diagrams checks fences, classification and review metadata', () => {
  assert.deepEqual(checkDiagrams(fixture, '2026-12-04'), expected)
  assert.deepEqual(checkDiagrams(fixture, '2000-03-31').overdue, [])
})

test('DIAGRAMS reports by default, fails on structural problems and rejects unknown options', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'docs-diagrams-'))
  try {
    cpSync(fixture, root, { recursive: true })
    const verifier = path.join(root, 'tools/verify')
    mkdirSync(verifier, { recursive: true })
    for (const file of ['diagrams.ts', 'docs-check.ts', 'review-dates.ts', 'contracts.ts', 'checked.ts', 'freshness.ts']) {
      cpSync(path.join(import.meta.dirname, file), path.join(verifier, file), { recursive: false })
    }
    const run = (file: string, ...args: string[]) => spawnSync(process.execPath,
      ['--disallow-code-generation-from-strings', path.join(verifier, file), ...args],
      { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
    const report = run('diagrams.ts')
    assert.equal(report.status, 0, report.stderr)
    const overdue = 'DIAGRAMS [DOCS-diagrams] PRINCIPLES.md:10: overdue since 2000-03-31'
    assert.deepEqual(report.stdout.trimEnd().split(/\r?\n/), [
      ...expected.problems.map(problem => 'DIAGRAMS [DOCS-diagrams] ' + problem),
      overdue,
      'DIAGRAMS: 13 problem(s), 1 overdue (report-only)',
    ])
    const strict = run('diagrams.ts', '--fail')
    assert.equal(strict.status, 1, strict.stderr)
    assert.equal(strict.stdout, report.stdout)
    const misuse = run('diagrams.ts', '--json')
    assert.equal(misuse.status, 2, misuse.stderr)
    assert.equal(misuse.stdout.trimEnd(), 'Usage: node tools/verify/diagrams.ts [--fail]')

    rmSync(path.join(root, broken))
    const late = run('diagrams.ts', '--fail')
    assert.equal(late.status, 0, late.stderr)
    assert.deepEqual(late.stdout.trimEnd().split(/\r?\n/), [overdue, 'DIAGRAMS: 0 problem(s), 1 overdue (report-only)'])
    const json = run('freshness.ts', '--json')
    assert.equal(json.status, 0, json.stderr)
    assert.deepEqual(JSON.parse(json.stdout), { problems: [], overdue: expected.overdue })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('DOCS-diagrams finds no structural problems in the repository', () => {
  assert.deepEqual(checkDiagrams(repo).problems, [])
})
