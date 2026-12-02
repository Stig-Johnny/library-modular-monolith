import assert from 'node:assert/strict'
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { compareOutcomes, gateCases } from './test-support/gate-cases.ts'

test('V-7: one changed diagnostic at the same violation count records a difference', () => {
  const differences: string[] = []
  const original = () => [{ file: 'sample.ts', line: 4, message: 'expected component' }]
  const changed = () => [{ file: 'sample.ts', line: 4, message: 'unknown component' }]
  assert.throws(() => compareOutcomes('diagnostic', original, changed, differences), /gate results differ for diagnostic/)
  assert.deepEqual(differences, ['diagnostic'])
  assert.deepEqual(compareOutcomes('restored', original, () => original().map((row) => ({ ...row }))), original())
})

test('V-7: result ordering and returning instead of throwing are observable', () => {
  assert.throws(() => compareOutcomes('ordered', () => ['first', 'second'], () => ['second', 'first']), /gate results differ/)
  assert.throws(() => compareOutcomes('refusal', () => { throw new Error('bad input') }, () => []), /gate results differ/)
})

test('V-7: refusals compare the error class, message and line and preserve the original error', () => {
  const original = Object.assign(new TypeError('edge'), { line: 4 })
  const refuse = () => { throw original }
  const failWith = (error: Error) => () => { throw error }
  assert.throws(() => compareOutcomes('same', refuse, failWith(Object.assign(new TypeError('edge'), { line: 4 }))),
    (error: unknown) => error === original)
  for (const other of [Object.assign(new Error('edge'), { line: 4 }),
    Object.assign(new TypeError('edge'), { line: 5 }), Object.assign(new TypeError('node'), { line: 4 })]) {
    assert.throws(() => compareOutcomes('different', refuse, failWith(other)), /gate results differ/)
  }
})

test('V-7: wiring the same gate to both sides of an inline comparison fails', () => {
  const cases = gateCases('same-implementation.test.ts')
  const reader = (source: string) => source
  assert.throws(() => cases.entry(reader, reader), /independent candidate/)
})

test('V-7: every pinned gate suite still registers its runtime inventory', () => {
  const dir = import.meta.dirname
  const pins: Record<string, unknown> = JSON.parse(readFileSync(path.join(dir, 'test-support/inline-cases.json'), 'utf8'))
  const suites = readdirSync(dir)
    .filter((name) => name.endsWith('.test.ts') && /^cases\.verifyInventory\(\)$/m.test(readFileSync(path.join(dir, name), 'utf8')))
    .map((name) => path.basename(name, '.test.ts')).sort()
  assert.deepEqual(suites, Object.keys(pins).sort())
})

test('V-7: replacing a literal in a loop changes case identity at the same invocation count', () => {
  function inventory(values: string[]) {
    const suite = gateCases('loop.test.ts')
    const entry = suite.entry(function read(value: string) { return value.length })
    for (const value of values) entry(value)
    return suite.inventory()
  }
  const original = inventory(['one', 'two'])
  const duplicate = inventory(['one', 'one'])
  assert.equal(duplicate.read?.count, 2)
  assert.equal(original.read?.count, 2)
  assert.notEqual(duplicate.read?.sha256, original.read?.sha256)
})

test('V-7: generated trees with the same bytes have the same identity across fresh directories', () => {
  function inventory(contents: string) {
    const suite = gateCases('tree.test.ts')
    const dir = suite.temporary('v7-input-')
    try {
      writeFileSync(path.join(dir, 'input.md'), contents)
      const read = suite.entry(function contentsOf(root: string) { return readFileSync(path.join(root, 'input.md'), 'utf8') })
      read(dir)
      return suite.inventory()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
  const original = inventory('one')
  assert.deepEqual(inventory('one'), original)
  const changed = inventory('two')
  assert.equal(changed.contentsOf?.count, original.contentsOf?.count)
  assert.notEqual(changed.contentsOf?.sha256, original.contentsOf?.sha256)
})
