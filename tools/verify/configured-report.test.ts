import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { readConfigFile } from './engine/config-data.ts'
import { validateLibraryConfig } from './engine/config.ts'
import { runAll, runDotnet, droppedLine, repositoryStandards } from './fixtures/v7-legacy/all.ts'
import { runDotnet as shippedDotnet } from './all.ts'
import { configuredVerification } from './configured-verification.ts'
import { loadRepositoryConfig } from './repository-config.ts'
import { RULES } from './fixtures/v7-legacy/rules.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const policy = loadRepositoryConfig(repo)

test('both CLI modes reproduce production stdout and exit status on the full checkout', () => {
  for (const args of [[], ['--without', 'worker']]) {
    const cli = spawnSync(process.execPath, ['--disallow-code-generation-from-strings', path.join(import.meta.dirname, 'all.ts'), ...args],
      { cwd: repo, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
    if (cli.error) throw cli.error
    const contracts = path.join(repo, 'docs/architecture')
    const without = args.length ? 'worker' : null
    const node = runAll(path.join(repo, 'apps/node/src'), contracts, repositoryStandards(repo, new Date().toISOString().slice(0, 10)), without)
    const managed = runDotnet(repo, contracts, without)
    const lines = [...node.lines, ...managed.lines]
    if (without) lines.push(droppedLine(without, node.dropped + managed.dropped))
    const status = Math.max(node.exitCode, managed.exitCode)
    assert.equal(cli.status, 0, cli.stderr + cli.stdout)
    assert.equal(status, cli.status)
    assert.equal(lines.join('\n') + '\n', cli.stdout)
  }
})

test('the configured command preserves missing source and reports its own command path on usage errors', () => {
  const changed = structuredClone(policy)
  changed.library = validateLibraryConfig(readConfigFile(import.meta.dirname, 'migration/newsroom-policy.json'))
  const { command } = configuredVerification(changed)
  const root = mkdtempSync(path.join(tmpdir(), 'partial-command-'))
  try {
    const contracts = changed.library.roots.contracts
    mkdirSync(path.join(root, contracts), { recursive: true })
    cpSync(path.join(import.meta.dirname, 'migration/newsroom-contracts.md'), path.join(root, contracts, 'catalog.md'), { recursive: false })
    const lines: string[] = []
    const print = (line: string) => lines.push(line)
    assert.equal(command(root, ['--without', 'worker'], '2026-12-02', print), 0)
    assert.ok(lines.includes('G1, G2, G3, G4: code/ does not exist yet; nothing to check'))
    assert.equal(lines.at(-1), '--without worker: dropped 0 violation(s) of worker rules')
    for (const args of [['--without'], ['--without', 'design'], ['--other']]) {
      assert.throws(() => command(root, args, '2026-12-02', print),
        error => error instanceof Error && error.message === 'usage: node audit/all.ts [--without worker]')
    }
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('the repository supplies all rule descriptions in fixed engine order and cannot reclassify a rule', () => {
  assert.deepEqual(configuredVerification(policy).rules, RULES)
  const changed = structuredClone(policy)
  changed.notes.reverse()
  const note = changed.notes.find(rule => rule.id === 'G8-cast-reason')
  assert.ok(note)
  note.summary = 'State the reason for this cast.'
  note.motivatedBy = 'Editorial review'
  const rules = configuredVerification(changed).rules
  assert.deepEqual(rules.map(rule => rule.id), RULES.map(rule => rule.id))
  assert.deepEqual(rules.find(rule => rule.id === note.id), { ...note, gate: 'G8', kind: 'worker' })
})

test('malformed contracts with no managed tree preserve the original diagnostic, filter summary and failure status', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'invalid-contract-'))
  const contracts = path.join(root, policy.library.roots.contracts)
  const day = '2026-12-02'
  try {
    cpSync(path.join(import.meta.dirname, 'fixtures/duplicate-across'), contracts, { recursive: true })
    for (const without of [null, 'worker'] as const) {
      const node = runAll(path.join(root, policy.library.roots.nodeSource), contracts, repositoryStandards(root, day), without)
      const managed = runDotnet(root, contracts, without)
      assert.deepEqual(shippedDotnet(root, contracts, without), managed)
      const original = [...node.lines, ...managed.lines]
      if (without) original.push(droppedLine(without, node.dropped + managed.dropped))
      const lines: string[] = []
      const status = configuredVerification(policy).command(root, without ? ['--without', without] : [], day, line => lines.push(line))
      assert.equal(status, 1)
      assert.deepEqual(lines, original)
    }
  } finally { rmSync(root, { recursive: true, force: true }) }
})
