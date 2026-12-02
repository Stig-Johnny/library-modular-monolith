// D52 (plan row V-1): the rule register is the one list of what the gates enforce. These tests read the
// gates' source and the docs, so neither can drift from it.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { policyCases as gateCases } from './test-support/policy-cases.ts'

import { configuredKind } from './engine/rule-register.ts'
import { loadRepositoryConfig } from './repository-config.ts'
import * as legacyRules from './rules.ts'
import { RULES } from './rules.ts'

const cases = gateCases(import.meta.filename)
const test = cases.test
const kindOf = cases.entry(legacyRules.kindOf, configuredKind(loadRepositoryConfig(path.resolve(import.meta.dirname, '../..')).library.roots.verifier))

const verifyDir = import.meta.dirname
const repo = path.resolve(verifyDir, '../..')

/** A rule id as a gate writes it: a quoted literal such as 'G8-cast-reason'. */
const RULE_LITERAL = /'((?:G[1-8]|CS|NET|PARITY)-[a-z][a-z0-9-]*)'/g
/** A rule id as the docs write it: in backticks. */
const RULE_IN_DOCS = /`((?:G[1-8]|CS|NET|PARITY)-[a-z][a-z0-9-]*)`/g

/** The original gates and the new engine both emit IDs from the register. */
function emittedIds(): Set<string> {
  const ids = new Set<string>()
  const gates = [
    ...readdirSync(verifyDir),
    ...readdirSync(path.join(verifyDir, 'engine'), { recursive: true }).map((name) => path.join('engine', name)),
  ].filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && name !== 'rules.ts' && name !== path.join('engine', 'rule-register.ts'))
  for (const name of gates) {
    for (const match of readFileSync(path.join(verifyDir, name), 'utf8').matchAll(RULE_LITERAL)) ids.add(match[1] ?? '')
  }
  return ids
}

const registered = RULES.map((rule) => rule.id)

test('D52: the register has no duplicate id', () => {
  assert.equal(new Set(registered).size, registered.length)
})

test('D52: every id a gate emits is in the register, and every registered id is emitted by a gate', () => {
  const emitted = emittedIds()
  assert.deepEqual([...emitted].filter((id) => !registered.includes(id)).sort(), [])
  assert.deepEqual(registered.filter((id) => !emitted.has(id)).sort(), [])
})

test('D52: every rule has a summary and names what motivated it, and an unknown id throws', () => {
  assert.deepEqual(RULES.filter((rule) => rule.summary === '' || rule.motivatedBy === '').map((rule) => rule.id), [])
  assert.equal(kindOf('G8-cast-reason'), 'worker')
  assert.equal(kindOf('G8-test-reads-only'), 'design')
  assert.throws(() => kindOf('G8-no-such-rule'), /not in tools\/verify\/rules\.ts/)
})

test('D52: the verification README states both counts as the register has them', () => {
  const readme = readFileSync(path.join(repo, 'docs/verification/README.md'), 'utf8')
  const counts = /\*\*Rule kinds \(D52\):\*\* (\d+) design and (\d+) worker rules/.exec(readme)
  assert.ok(counts, 'docs/verification/README.md has no "Rule kinds (D52)" line')
  const design = RULES.filter((rule) => rule.kind === 'design').length
  const worker = RULES.filter((rule) => rule.kind === 'worker').length
  assert.deepEqual([Number(counts[1]), Number(counts[2])], [design, worker])
})

test('D52: the code standards table names every registered rule once, with its kind', () => {
  const standards = readFileSync(path.join(repo, 'docs/code-standards.md'), 'utf8')
  const table = standards.slice(standards.indexOf('## What the gates check'), standards.indexOf('## What every review checks'))
  const named: string[] = []
  for (const row of table.split('\n').filter((line) => line.startsWith('| '))) {
    const kind = row.includes('| worker |') ? 'worker' : row.includes('| design |') ? 'design' : 'none'
    for (const match of row.matchAll(RULE_IN_DOCS)) {
      const id = match[1] ?? ''
      named.push(id)
      assert.equal(kind, registered.includes(id) ? kindOf(id) : 'unknown', `${id} in docs/code-standards.md`)
    }
  }
  assert.deepEqual([...named].sort(), [...registered].sort())
})

cases.verifyInventory()
