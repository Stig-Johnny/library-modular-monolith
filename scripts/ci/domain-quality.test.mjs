import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { checkDomainCoverage } from './domain-coverage.mjs'
import { checkPolicyResult } from './policy-mutations.mjs'

test('G7 checks the threshold per file and counts absent reports as zero', () => {
  const file = (name, covered) => ({ path: path.resolve(name), coveredLineCount: covered, totalLineCount: 100 })
  const expected = ['a.ts', 'b.ts']
  assert.doesNotThrow(() => checkDomainCoverage(expected, [file('a.ts', 90), file('b.ts', 100)]))
  assert.throws(() => checkDomainCoverage(expected, [file('a.ts', 89), file('b.ts', 100)]), /a\.ts: 89\/100/)
  assert.throws(() => checkDomainCoverage(expected, [file('a.ts', 100)]), /b\.ts: 0% \(never loaded\)/)
  assert.throws(() => checkDomainCoverage([], []), /no domain source files/)
})

test('G7 accepts a mutant kill only from the active scenario’s failed assertion', async () => {
  const scenario = 'S4/F1:'
  const passed = { type: 'test:pass', data: { name: scenario + ' restricted book' } }
  await checkPolicyResult([passed], scenario, false)
  await assert.rejects(checkPolicyResult([passed], scenario, true), /mutant survived/)
  await assert.rejects(checkPolicyResult([], scenario, true), /expected one active test/)
  const failure = error => ({
    type: 'test:fail',
    data: { name: passed.data.name, details: { error } },
  })
  const failed = failure({ cause: { code: 'ERR_ASSERTION' } })
  await checkPolicyResult([failed], scenario, true)
  await assert.rejects(checkPolicyResult([failed], scenario, false), /unexpected failure/)
  await assert.rejects(checkPolicyResult([failure(new SyntaxError())], scenario, true), /unexpected failure/)
})
