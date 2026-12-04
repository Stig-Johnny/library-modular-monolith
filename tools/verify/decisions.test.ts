import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { checkDecisions } from './decisions.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const fixture = path.join(import.meta.dirname, 'fixtures/decisions')
const expected = [
  'docs/adr/0001-missing-reciprocal.md:4: 0001 declares supersedes 0002 but 0002 lacks superseded_by 0001',
  'docs/adr/0001-missing-reciprocal.md:4: 0001 references missing decision D98',
  'docs/adr/0002-bad-status.md:4: ADR 0002 status must start with superseded when superseded_by is set',
  'docs/adr/0002-duplicate.md:1: duplicate decision 0002',
  'docs/decisions-log.md:3: D1 declares superseded_by 0001 but 0001 lacks supersedes D1',
  'docs/decisions-log.md:6: duplicate decision D3',
  'docs/decisions-log.md:7: D4 references missing decision 9999',
]

function runCli(root: string, ...args: string[]) {
  const result = spawnSync(process.execPath,
    ['--disallow-code-generation-from-strings', path.join(root, 'tools/verify/decisions.ts'), ...args],
    { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
  if (result.error) throw result.error
  return result
}

test('DOCS-decisions reports every fixture problem in path and source order and accepts reciprocal pairs', () => {
  assert.deepEqual(checkDecisions(fixture), expected)
})

function checkCli(root: string): void {
  const verifier = path.join(root, 'tools/verify')
  mkdirSync(verifier, { recursive: true })
  for (const file of ['decisions.ts', 'docs-check.ts']) {
    cpSync(path.join(import.meta.dirname, file), path.join(verifier, file), { recursive: false })
  }
  const docs = path.join(root, 'docs')
  cpSync(path.join(fixture, 'docs'), docs, { recursive: true })

  const report = runCli(root)
  assert.equal(report.status, 0, report.stderr)
  assert.deepEqual(report.stdout.trimEnd().split(/\r?\n/), [
    ...expected.map(problem => `DECISIONS [DOCS-decisions] ${problem}`),
    `DECISIONS: ${expected.length} problem(s) (report-only)`,
  ])
  const strict = runCli(root, '--fail')
  assert.equal(strict.status, 1, strict.stdout + strict.stderr)
  assert.equal(strict.stdout.trimEnd().split(/\r?\n/).at(-1), `DECISIONS: ${expected.length} problem(s)`)
  const unknown = runCli(root, '--unknown')
  assert.equal(unknown.status, 2, unknown.stdout + unknown.stderr)
  assert.equal(unknown.stdout.trimEnd(), 'Usage: node tools/verify/decisions.ts [--fail]')

  rmSync(docs, { recursive: true })
  const adrs = path.join(docs, 'adr')
  mkdirSync(adrs, { recursive: true })
  writeFileSync(path.join(adrs, '0001-good.md'), [
    '---', 'title: Good', 'status: accepted', 'supersedes: [D1, 0002]', '---', '',
  ].join('\r\n'))
  writeFileSync(path.join(adrs, '0002-partial.md'), [
    '---', 'title: Partial', 'status: superseded in part (Java)', 'superseded_by: 0001', '---', '',
  ].join('\r\n'))
  writeFileSync(path.join(docs, 'decisions-log.md'), [
    '| # | Decision | Decided | By |',
    '|---|---|---|---|',
    '| D1 | Old decision<br>**Superseded by 0001** | Recorded | Owner |',
    '',
  ].join('\r\n'))
  const good = runCli(root, '--fail')
  assert.equal(good.status, 0, good.stderr)
  assert.equal(good.stdout.trimEnd(), 'DECISIONS: 0 problem(s)')
}

test('DOCS-decisions reports by default, fails on request and rejects unknown arguments', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'decisions-'))
  try {
    checkCli(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('DOCS-decisions finds no problems in the real docs tree', () => {
  assert.deepEqual(checkDecisions(repo), [])
})
