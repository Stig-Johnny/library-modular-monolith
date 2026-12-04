import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { checkFrontmatter } from './frontmatter.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const fixture = path.join(import.meta.dirname, 'fixtures/frontmatter')
const expected = [
  'docs/empty-title.md: missing key(s): title',
  'docs/missing-status.md: missing key(s): status',
  'docs/nested/page.md: missing key(s): title, status',
  'docs/no-frontmatter.md: no front matter',
]

function withTempRepo(check: (root: string) => void): void {
  const root = mkdtempSync(path.join(tmpdir(), 'frontmatter-'))
  try {
    check(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

function runCli(root: string, ...args: string[]) {
  const result = spawnSync(process.execPath,
    ['--disallow-code-generation-from-strings', path.join(root, 'tools/verify/frontmatter.ts'), ...args],
    { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
  if (result.error) throw result.error
  return result
}

test('DOCS-frontmatter lists only invalid pages in path order, including nested pages', () => {
  assert.deepEqual(checkFrontmatter(fixture), expected)
})

test('DOCS-frontmatter requires a closing fence', () => {
  withTempRepo(root => {
    mkdirSync(path.join(root, 'docs'))
    writeFileSync(path.join(root, 'docs/unclosed.md'), '---\ntitle: Test\nstatus: reviewed\n')
    assert.deepEqual(checkFrontmatter(root), ['docs/unclosed.md: no front matter'])
  })
})

test('DOCS-frontmatter skips linked directories, including a linked docs root', () => {
  withTempRepo(root => {
    const docs = path.join(root, 'docs')
    const outside = path.join(root, 'outside')
    mkdirSync(outside)
    writeFileSync(path.join(outside, 'page.md'), '# Missing front matter\n')
    symlinkSync(outside, docs, 'junction')
    assert.deepEqual(checkFrontmatter(root), [])
    rmSync(docs)
    mkdirSync(docs)
    symlinkSync(outside, path.join(docs, 'linked'), 'junction')
    assert.deepEqual(checkFrontmatter(root), [])
  })
})

test('DOCS-frontmatter reports findings by default, fails on request and rejects unknown arguments', () => {
  withTempRepo(root => {
    const verifier = path.join(root, 'tools/verify')
    mkdirSync(verifier, { recursive: true })
    for (const file of ['frontmatter.ts', 'docs-check.ts']) {
      cpSync(path.join(import.meta.dirname, file), path.join(verifier, file), { recursive: false })
    }
    cpSync(path.join(fixture, 'docs'), path.join(root, 'docs'), { recursive: true })

    const report = runCli(root)
    assert.equal(report.status, 0, report.stderr)
    assert.deepEqual(report.stdout.trimEnd().split(/\r?\n/), [
      ...expected.map(problem => `FRONTMATTER [DOCS-frontmatter] ${problem}`),
      'FRONTMATTER: 4 page(s) without the agreed keys (report-only)',
    ])

    const strict = runCli(root, '--fail')
    assert.equal(strict.status, 1, strict.stdout + strict.stderr)

    const unknown = runCli(root, '--unknown')
    assert.equal(unknown.status, 2, unknown.stdout + unknown.stderr)
    assert.match(unknown.stdout, /^Usage: node tools\/verify\/frontmatter\.ts \[--fail\]/)

    const docs = path.join(root, 'docs')
    rmSync(docs, { recursive: true })
    mkdirSync(docs)
    writeFileSync(path.join(docs, 'good.md'), '---\r\ntitle: Good\r\nstatus: reviewed\r\n---\r\n')
    const good = runCli(root, '--fail')
    assert.equal(good.status, 0, good.stderr)
    assert.equal(good.stdout.trimEnd(), 'FRONTMATTER: 0 page(s) without the agreed keys')
  })
})

test('DOCS-frontmatter returns repository-relative findings for the real docs tree', () => {
  const problems = checkFrontmatter(repo)
  assert.ok(Array.isArray(problems))
  assert.ok(problems.every(problem => typeof problem === 'string' && problem.startsWith('docs/')))
})
