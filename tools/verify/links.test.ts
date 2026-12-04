import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { checkLinks } from './links.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const fixture = path.join(import.meta.dirname, 'fixtures/links')
const expected = [
  'README.md:26: missing.md: missing file',
  'README.md:27: docs/nested/page.md#inside-the-fence: missing anchor',
  'README.md:28: ../outside.md: outside the repository',
  'README.md:29: docs/missing-ref.md: missing file',
  'docs/nested/page.md:28: #front-matter-heading: missing anchor',
  'docs/nested/with space.md:4: page.md#absent: missing anchor',
]

function withTempRepo(check: (root: string) => void): void {
  const root = mkdtempSync(path.join(tmpdir(), 'links-'))
  try {
    check(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

function runCli(root: string, ...args: string[]) {
  const result = spawnSync(process.execPath,
    ['--disallow-code-generation-from-strings', path.join(root, 'tools/verify/links.ts'), ...args],
    { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
  if (result.error) throw result.error
  return result
}

test('DOCS-links lists only broken destinations in path and source order, including CRLF', () => {
  assert.deepEqual(checkLinks(fixture), expected)
})

test('DOCS-links drops heading punctuation, keeps Unicode letters and numbers, and numbers slug collisions', () => {
  withTempRepo(root => {
    writeFileSync(path.join(root, 'README.md'), [
      '# Café, 東京_2!',
      '# Café, 東京_2!',
      '# Café, 東京_2-1!',
      '# Café, 東京_2!',
      '[Base](#caf%C3%A9-%E6%9D%B1%E4%BA%AC_2)',
      '[Duplicate](#café-東京_2-1)',
      '[Already taken](#café-東京_2-1-1)',
      '[Third use](#café-東京_2-2)',
      '[Punctuation was removed](#café,-東京_2!)',
    ].join('\n'))
    assert.deepEqual(checkLinks(root), ['README.md:9: #café,-東京_2!: missing anchor'])
  })
})

test('DOCS-links checks linked images and balanced or escaped parentheses in destinations', () => {
  withTempRepo(root => {
    writeFileSync(path.join(root, 'page(1).md'), '# Present\n')
    writeFileSync(path.join(root, 'README.md'), [
      '[![Broken image](missing.png)](page(1).md#present "A title")',
      '[Escaped](page\\(1\\).md#present)',
      '[Broken image](missing.png#fragment)',
      '[Non-Markdown fragment](asset.txt#fragment)',
    ].join('\n'))
    writeFileSync(path.join(root, 'asset.txt'), '')
    assert.deepEqual(checkLinks(root), [
      'README.md:1: missing.png: missing file',
      'README.md:3: missing.png#fragment: missing file',
    ])
  })
})

test('DOCS-links skips linked folders in the scan and while resolving destinations', () => {
  withTempRepo(root => {
    const docs = path.join(root, 'docs')
    const other = path.join(root, 'other')
    mkdirSync(other)
    writeFileSync(path.join(other, 'page.md'), '[Broken](missing.md)\n')
    symlinkSync(other, docs, 'junction')
    assert.deepEqual(checkLinks(root), [])
    rmSync(docs)
    mkdirSync(docs)
    symlinkSync(other, path.join(docs, 'linked'), 'junction')
    writeFileSync(path.join(root, 'README.md'), '[Linked](docs/linked/page.md)\n')
    assert.deepEqual(checkLinks(root), ['README.md:1: docs/linked/page.md: missing file'])
  })
})

test('DOCS-links reports by default, fails on request and rejects unknown arguments', () => {
  withTempRepo(root => {
    const verifier = path.join(root, 'tools/verify')
    mkdirSync(verifier, { recursive: true })
    for (const file of ['links.ts', 'docs-check.ts']) {
      cpSync(path.join(import.meta.dirname, file), path.join(verifier, file), { recursive: false })
    }
    const docs = path.join(root, 'docs')
    const readme = path.join(root, 'README.md')
    cpSync(path.join(fixture, 'docs'), docs, { recursive: true })
    cpSync(path.join(fixture, 'README.md'), readme, { recursive: false })

    const report = runCli(root)
    assert.equal(report.status, 0, report.stderr)
    assert.deepEqual(report.stdout.trimEnd().split(/\r?\n/), [
      ...expected.map(problem => `LINKS [DOCS-links] ${problem}`),
      `LINKS: ${expected.length} broken link(s) (report-only)`,
    ])
    const strict = runCli(root, '--fail')
    assert.equal(strict.status, 1, strict.stdout + strict.stderr)
    assert.equal(strict.stdout.trimEnd().split(/\r?\n/).at(-1), `LINKS: ${expected.length} broken link(s)`)
    const unknown = runCli(root, '--unknown')
    assert.equal(unknown.status, 2, unknown.stdout + unknown.stderr)
    assert.match(unknown.stdout, /^Usage: node tools\/verify\/links\.ts \[--fail\]/)

    rmSync(docs, { recursive: true })
    mkdirSync(docs)
    writeFileSync(path.join(docs, 'good.md'), '# Good\r\n')
    writeFileSync(readme, '[Good](docs/good.md#good)\n')
    const good = runCli(root, '--fail')
    assert.equal(good.status, 0, good.stderr)
    assert.equal(good.stdout.trimEnd(), 'LINKS: 0 broken link(s)')
  })
})

test('DOCS-links returns repository-relative findings for the real docs tree', () => {
  const problems = checkLinks(repo)
  assert.ok(Array.isArray(problems))
  assert.ok(problems.every(problem => typeof problem === 'string' && /^(?:README\.md|docs\/.+):\d+: /.test(problem)))
})
