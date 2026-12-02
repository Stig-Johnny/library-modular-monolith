import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { corpus, fixtureFiles, legacy } from './migration/corpus.ts'
import { compareOutcomes } from './test-support/gate-cases.ts'
import { candidate } from './test-support/node-candidate.ts'
import { candidate as csharp } from './test-support/csharp-candidate.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const data = path.join(import.meta.dirname, 'migration')
const oracle: { commit: string; files: Record<string, string> } =
  JSON.parse(readFileSync(path.join(data, 'oracle.json'), 'utf8'))

test('V-7: each archived reader matches the reviewed Step 4 source and its relocation', () => {
  const prior = Object.assign({}, ...['step2-wiring.json', 'step3-wiring.json', 'step4-wiring.json']
    .map(name => JSON.parse(readFileSync(path.join(data, name), 'utf8'))))
  const pins: Record<string, { original: string; archive: string }> = JSON.parse(readFileSync(path.join(data, 'step5-oracle.json'), 'utf8'))
  const directory = path.join(import.meta.dirname, 'fixtures/v7-legacy')
  assert.deepEqual(readdirSync(directory).sort(), Object.keys(pins).sort())
  for (const [file, pin] of Object.entries(pins)) {
    const source = 'tools/verify/' + file
    assert.equal(pin.original, prior[source]?.sha256 ?? oracle.files[source], file)
    assert.equal(createHash('sha256').update(readFileSync(path.join(directory, file))).digest('hex'), pin.archive, file)
  }
})

test('V-7: the legacy side uses the reviewed gate sources', () => {
  const wiring: Record<string, { sha256: string; change: string }> =
    Object.assign({}, ...['step2-wiring.json', 'step3-wiring.json', 'step4-wiring.json', 'step5-wiring.json'].map(file => JSON.parse(readFileSync(path.join(data, file), 'utf8'))))
  for (const [file, edit] of Object.entries(wiring)) {
    assert.ok(Object.hasOwn(oracle.files, file) && edit.change.length > 0, file)
  }
  for (const [file, hash] of Object.entries(oracle.files)) {
    assert.equal(createHash('sha256').update(readFileSync(path.join(repo, file))).digest('hex'), wiring[file]?.sha256 ?? hash, file)
  }
})

// Keep absolute paths meaningful across CI and the VM by mapping their one known checkout prefix.
// JSON's normal encoding loses Sets, Maps and Error details; capture those before serializing.
function snapshot(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (item instanceof Set) return { set: [...item] }
    if (item instanceof Map) return { map: [...item] }
    if (item instanceof Error) return { ...item, class: item.constructor.name, message: item.message }
    if (typeof item === 'string') return item.replaceAll(repo + '/', '<checkout>/')
    return item
  })
}

test('V-7: original results and refusals on every fixture and both real apps', () => {
  const cases = corpus(repo, oracle.commit)
  const ids = new Set<string>()
  const groups = new Map<string, ReturnType<typeof createHash>>()
  const configured = { ...legacy, ...candidate, ...csharp }
  const differences: string[] = []
  let compared = 0
  for (const entry of cases) {
    assert.ok(!ids.has(entry.id), 'duplicate corpus case ' + entry.id)
    ids.add(entry.id)
    let outcome: { returned: unknown } | { threw: unknown }
    try {
      if (entry.configured) compared++
      const value = entry.configured
        ? compareOutcomes(entry.id, () => entry.run(legacy), () => entry.run(configured), differences)
        : entry.run(legacy)
      outcome = { returned: value }
    }
    catch (error) { outcome = { threw: error } }
    const group = entry.id.split('/')[0] ?? ''
    const hash = groups.get(group) ?? createHash('sha256')
    hash.update(snapshot([entry.id, outcome]) + '\n')
    groups.set(group, hash)
  }
  const observed = Object.fromEntries([...groups].map(([group, hash]) => [group, hash.digest('hex')]))
  const fixtures = fixtureFiles(path.join(import.meta.dirname, 'fixtures'))
  const measured = { cases: cases.length, fixtureFiles: fixtures.length, results: observed }
  const expected: unknown = JSON.parse(readFileSync(path.join(data, 'outcomes.json'), 'utf8'))
  assert.deepEqual(differences, [])
  assert.equal(compared, 1_165, 'disk cases compared with the configured Node and C# paths')
  assert.deepEqual(measured, expected)
})
