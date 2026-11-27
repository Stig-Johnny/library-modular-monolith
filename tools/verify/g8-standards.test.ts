import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'

import { checkStandards } from './g8-standards.ts'

const fixtures = path.join(import.meta.dirname, 'fixtures/g8')

function check(name: string): string[] {
  const base = path.join(fixtures, name)
  return checkStandards(path.join(base, 'src'), path.join(base, 'checks'), base).map(
    (violation) => `${violation.file}:${violation.line}: ${violation.message}`,
  )
}

test('casts without a reason, unused exports and skippable assertions each fail', () => {
  assert.deepEqual(check('bad'), [
    'checks/price-checks.ts:5: an assertion inside an `if` can be skipped; assert the condition, then the value',
    'checks/price-checks.ts:7: an assertion inside an `if` can be skipped; assert the condition, then the value',
    'src/shop/domain/price.ts:4: a cast (`as`) needs a one-line reason in a comment on the line above',
    'src/shop/domain/price.ts:7: `unusedHelper` is exported but used by no other file',
    'src/shop/index.ts:2: `Price` is exported by a face but used by nothing outside it',
  ])
})

test('a cast with its reason, `as const`, renames, used exports and assert.fail pass', () => {
  assert.deepEqual(check('clean'), [])
})
