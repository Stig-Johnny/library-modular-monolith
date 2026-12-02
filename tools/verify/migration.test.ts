import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { corpus, filesBelow, legacy } from './migration/corpus.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const data = path.join(import.meta.dirname, 'migration')
const oracle: { commit: string; files: Record<string, string> } =
  JSON.parse(readFileSync(path.join(data, 'oracle.json'), 'utf8'))

test('V-7: the legacy side uses the reviewed gate sources', () => {
  for (const [file, hash] of Object.entries(oracle.files)) {
    assert.equal(createHash('sha256').update(readFileSync(path.join(repo, file))).digest('hex'), hash, file)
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
  for (const entry of cases) {
    assert.ok(!ids.has(entry.id), 'duplicate corpus case ' + entry.id)
    ids.add(entry.id)
    let outcome: { returned: unknown } | { threw: unknown }
    try { outcome = { returned: entry.run(legacy) } }
    catch (error) { outcome = { threw: error } }
    const group = entry.id.split('/')[0] ?? ''
    const hash = groups.get(group) ?? createHash('sha256')
    hash.update(snapshot([entry.id, outcome]) + '\n')
    groups.set(group, hash)
  }
  const observed = Object.fromEntries([...groups].map(([group, hash]) => [group, hash.digest('hex')]))
  const fixtureFiles = filesBelow(path.join(import.meta.dirname, 'fixtures'))
  const measured = { cases: cases.length, fixtureFiles: fixtureFiles.length, results: observed }
  const expected: unknown = JSON.parse(readFileSync(path.join(data, 'outcomes.json'), 'utf8'))
  console.log('V7_CORPUS ' + JSON.stringify(measured))
  assert.deepEqual(measured, expected)
})
