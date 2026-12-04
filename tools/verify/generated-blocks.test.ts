import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { checkGeneratedBlocks } from './generated-blocks.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const fixture = path.join(import.meta.dirname, 'fixtures/generated-blocks')
const expected = [
  '[DOCS-line-numbers] README.md:3: line number reference "src/example.ts:123"; use a symbol or heading',
  '[DOCS-line-numbers] README.md:3: line number reference "src/example.ts#L12-L22"; use a symbol or heading',
  '[DOCS-line-numbers] README.md:4: line number reference "line 12"; use a symbol or heading',
  '[DOCS-line-numbers] README.md:5: line number reference "lines 12-22"; use a symbol or heading',
  '[DOCS-line-numbers] README.md:6: line number reference "l. 12"; use a symbol or heading',
  '[DOCS-generated] docs/stale.md:6: stale generated block "rule-kinds"; run with --write',
  '[DOCS-generated] docs/unclosed.md:6: unclosed generated block "rule-kinds"',
  '[DOCS-generated] docs/unknown.md:6: unknown generator "does-not-exist"',
]

function runCli(root: string, ...args: string[]) {
  const result = spawnSync(process.execPath,
    ['--disallow-code-generation-from-strings', path.join(root, 'tools/verify/generated-blocks.ts'), ...args],
    { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
  if (result.error) throw result.error
  return result
}

test('DOCS-generated and DOCS-line-numbers report the fixture findings in path and source order', () => {
  assert.deepEqual(checkGeneratedBlocks(fixture), expected)
})

test('BLOCKS checks by default, fails on request and rewrites a stale CRLF block', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'docs-blocks-'))
  try {
    cpSync(fixture, root, { recursive: true })
    const verifier = path.join(root, 'tools/verify')
    mkdirSync(verifier, { recursive: true })
    for (const file of ['generated-blocks.ts', 'docs-generators.ts', 'docs-check.ts', 'checked.ts', 'contracts.ts', 'engine']) {
      cpSync(path.join(import.meta.dirname, file), path.join(verifier, file), { recursive: true })
    }

    for (const args of [[], ['--check'], ['--fail']]) {
      const report = runCli(root, ...args)
      const fail = args.includes('--fail')
      assert.equal(report.status, fail ? 1 : 0, report.stderr)
      assert.deepEqual(report.stdout.trimEnd().split(/\r?\n/), [
        ...expected.map(problem => 'BLOCKS ' + problem),
        `BLOCKS: ${expected.length} problem(s)${fail ? '' : ' (report-only)'}`,
      ])
    }
    for (const args of [['--unknown'], ['--check', '--fail']]) {
      const unknown = runCli(root, ...args)
      assert.equal(unknown.status, 2, unknown.stderr)
      assert.equal(unknown.stdout.trimEnd(), 'Usage: node tools/verify/generated-blocks.ts [--check | --fail | --write]')
    }

    for (const file of ['README.md', 'docs/unclosed.md', 'docs/unknown.md']) rmSync(path.join(root, file))
    const stale = path.join(root, 'docs/stale.md')
    const original = readFileSync(stale, 'utf8').replace(/\r?\n/g, '\r\n')
    writeFileSync(stale, original)
    const write = runCli(root, '--write')
    assert.equal(write.status, 0, write.stderr)
    assert.equal(write.stdout.trimEnd(), 'BLOCKS: 0 problem(s)')
    const updated = readFileSync(stale, 'utf8')
    assert.match(updated, /\*\*Rule kinds \(D52\):\*\* \d+ design and \d+ worker rules\./)
    assert.equal(updated.replace(/\*\*Rule kinds[^\r\n]+/, ''), original.replace(/\*\*Rule kinds[^\r\n]+/, ''))

    const strict = runCli(root, '--fail')
    assert.equal(strict.status, 0, strict.stderr)
    assert.equal(strict.stdout.trimEnd(), 'BLOCKS: 0 problem(s)')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('BLOCKS finds no problems on the real docs pages', () => {
  assert.deepEqual(checkGeneratedBlocks(repo), [])
})
