import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { configuredVerification } from './configured-verification.ts'
import { loadRepositoryConfig } from './repository-config.ts'
import { RULES } from './rules.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const policy = loadRepositoryConfig(repo)

test('both CLI modes reproduce production stdout and exit status on the full checkout', () => {
  const verifier = configuredVerification(policy)
  for (const args of [[], ['--without', 'worker']]) {
    const cli = spawnSync(process.execPath, [path.join(import.meta.dirname, 'all.ts'), ...args], { cwd: repo, encoding: 'utf8' })
    if (cli.error) throw cli.error
    const lines: string[] = []
    const status = verifier.command(repo, args, new Date().toISOString().slice(0, 10), line => lines.push(line))
    assert.equal(cli.status, 0, cli.stderr + cli.stdout)
    assert.equal(status, cli.status)
    assert.equal(lines.join('\n') + '\n', cli.stdout)
  }
})

test('the configured command preserves missing source and reports its own command path on usage errors', () => {
  const changed = structuredClone(policy)
  changed.library.roots.verifier = 'audit'
  changed.library.roots.nodeSource = 'product/code'
  const { command } = configuredVerification(changed)
  const root = mkdtempSync(path.join(tmpdir(), 'partial-command-'))
  try {
    const contracts = changed.library.roots.contracts
    cpSync(path.join(repo, contracts), path.join(root, contracts), { recursive: true })
    const lines: string[] = []
    const print = (line: string) => lines.push(line)
    assert.equal(command(root, ['--without', 'worker'], '2026-12-02', print), 0)
    assert.ok(lines.includes('G1, G2, G3, G4: code/ does not exist yet; nothing to check'))
    assert.equal(lines.at(-1), '--without worker: dropped 0 violation(s) of worker rules')
    for (const args of [['--without'], ['--without', 'design'], ['--other']]) {
      assert.throws(() => command(root, args, '2026-12-02', print),
        { name: 'Error', message: 'usage: node audit/all.ts [--without worker]' })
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
