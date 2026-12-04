import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

const repo = path.resolve(import.meta.dirname, '../..')
const starter = path.join(repo, 'starter')
const checks = ['frontmatter', 'links', 'decisions', 'generated-blocks', 'freshness', 'diagrams']

function node(cwd: string, ...args: string[]): string {
  const result = spawnSync(process.execPath, ['--disallow-code-generation-from-strings', ...args],
    { cwd, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
  if (result.error) throw result.error
  assert.equal(result.status, 0, result.stderr + result.stdout)
  return result.stdout.trimEnd()
}

test('starter docs and weekly workflow match their generator', () => {
  assert.equal(node(repo, 'tools/verify/starter-docs.ts', '--check'), 'Starter docs files are current.')
})

test('a standalone starter runs all six checks and detects all six broken fixtures using Node alone', () => {
  const copy = mkdtempSync(path.join(tmpdir(), 'starter-docs-'))
  try {
    cpSync(starter, copy, { recursive: true })
    assert.match(node(copy, 'tools/docs/selftest.ts'), /\n6 broken docs fixtures detected\.$/)
    for (const check of checks) assert.match(node(copy, `tools/docs/${check}.ts`, '--fail'), /: 0 /)
  } finally {
    rmSync(copy, { recursive: true, force: true })
  }
})

function workflow(root: string, file: string): string {
  return readFileSync(path.join(root, '.github/workflows', file), 'utf8').replace(/\r\n/g, '\n')
}

test('starter workflows use the main action pins and least privilege for each job', () => {
  const main = workflow(repo, 'ci.yml')
  const ci = workflow(starter, 'ci.yml')
  const weekly = workflow(starter, 'docs-freshness.yml')
  const actionPins = (text: string) => [...text.matchAll(/^ +(?:- )?uses: (\S+)/gm)].map(match => match[1])
  // Main also builds the C# backend through a repository-local action. Only external actions have pins.
  const mainPins = actionPins(main).filter(pin => !pin?.startsWith('./'))
  for (const text of [ci, weekly]) {
    const pins = actionPins(text)
    assert.deepEqual(pins, [...new Set(mainPins)])
    assert.equal(pins.length, 2)
    for (const pin of pins) assert.match(pin ?? '', /^actions\/(?:checkout|setup-node)@[0-9a-f]{40}$/)
    assert.match(text, /^permissions: \{\}$/m)
    assert.match(text, /persist-credentials: false/)
    assert.match(text, /package-manager-cache: false/)
    assert.equal(/^\s*node-version: .*$/m.exec(text)?.[0], /^\s*node-version: .*$/m.exec(main)?.[0])
    const jobs = text.split('\njobs:\n')[1] ?? ''
    assert.deepEqual([...jobs.matchAll(/^  (\w+):\n    \S/gm)].map(match => match[1]),
      text === ci ? ['check'] : ['report'])
  }
  assert.match(ci, /^on:\n  pull_request:\n  push:\n    branches: \[main\]\n/m)
  assert.match(ci, /^    permissions:\n      contents: read\n    steps:/m)
  assert.ok(ci.includes(`for check in ${checks.join(' ')}; do\n` +
    '            node --disallow-code-generation-from-strings "tools/docs/${check}.ts"\n'))
  assert.match(weekly, /^on:\n  schedule:\n    - cron: '0 6 \* \* 1'\n  workflow_dispatch:\n/m)
  assert.match(weekly, /^    if: github\.ref == format\('refs\/heads\/\{0\}', github\.event\.repository\.default_branch\)$/m)
  assert.match(weekly, /^    permissions:\n      contents: read\n      issues: write\n    steps:/m)
  assert.match(weekly, /env:\n          GITHUB_TOKEN: \$\{\{ github\.token \}\}\n        run: \|\n/)
  assert.deepEqual(weekly.match(/^        run:.*/gm), ['        run: |'])
  assert.match(weekly.trimEnd(), /node --disallow-code-generation-from-strings tools\/docs\/freshness\.ts --json \\\n +\| node --disallow-code-generation-from-strings scripts\/ci\/docs-freshness\.mjs$/)
})
