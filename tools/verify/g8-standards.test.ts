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

test('casts without a reason, unused exports (a same-named local and a test-only use do not count), skippable assertions and a test reaching the flow log writer each fail', () => {
  assert.deepEqual(check('bad'), [
    "checks/flow-checks.ts:1: a test may not import main.ts's flow log writer (`openFlowLog`, or main.ts with `*`): the recorder, not the test, writes the evidence",
    "checks/flow-checks.ts:2: a test may not import main.ts's flow log writer (`openFlowLog`, or main.ts with `*`): the recorder, not the test, writes the evidence",
    "checks/flow-checks.ts:3: a test may not import main.ts's flow log writer (`openFlowLog`, or main.ts with `*`): the recorder, not the test, writes the evidence",
    'checks/price-checks.ts:6: an assertion inside an `if` can be skipped; assert the condition, then the value',
    'checks/price-checks.ts:8: an assertion inside an `if` can be skipped; assert the condition, then the value',
    'src/shop/domain/price.ts:1: `Price` is exported but no other src/ file imports it',
    'src/shop/domain/price.ts:4: a cast (`as`) needs a one-line reason in a comment on the line above',
    'src/shop/domain/price.ts:7: `unusedHelper` is exported but no other src/ file imports it',
    'src/shop/domain/price.ts:11: `testOnlyHelper` is exported but no other src/ file imports it',
    'src/shop/domain/price.ts:15: `UnnamedError` is exported but no other src/ file imports it',
    'src/shop/index.ts:2: `Price` is exported by a face but imported by nothing outside it',
  ])
})

test('a cast with its reason, `as const`, renames, used exports, assert.fail and a test importing another name from main.ts pass', () => {
  assert.deepEqual(check('clean'), [])
})
