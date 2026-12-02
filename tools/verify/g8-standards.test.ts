import assert from 'node:assert/strict'
import path from 'node:path'
import { candidate } from './test-support/node-candidate.ts'
import { policyCases as gateCases } from './test-support/policy-cases.ts'

import * as legacyG8Standards from './fixtures/v7-legacy/g8-standards.ts'

const cases = gateCases(import.meta.filename)
const test = cases.test
const checkStandards = cases.entry(legacyG8Standards.checkStandards, candidate.checkStandards)

const fixtures = path.join(import.meta.dirname, 'fixtures/g8')

function check(name: string): string[] {
  const base = path.join(fixtures, name)
  return checkStandards(path.join(base, 'src'), path.join(base, 'checks'), base).map(
    (violation) => `${violation.file}:${violation.line}: ${violation.message}`,
  )
}

test('casts without a reason, unused exports (a same-named local and a test-only use do not count), skippable assertions, a test reaching the flow log writer and a test reaching a file writer each fail', () => {
  assert.deepEqual(check('bad'), [
    "checks/flow-checks.ts:1: a test may not import main.ts's flow log writer (`openFlowLog`, or main.ts with `*`): the recorder, not the test, writes the evidence",
    "checks/flow-checks.ts:2: a test may not import main.ts's flow log writer (`openFlowLog`, or main.ts with `*`): the recorder, not the test, writes the evidence",
    "checks/flow-checks.ts:3: a test may not import main.ts's flow log writer (`openFlowLog`, or main.ts with `*`): the recorder, not the test, writes the evidence",
    "checks/flow-checks.ts:7: a test may not import main.ts's flow log writer (`openFlowLog`, or main.ts with `*`): the recorder, not the test, writes the evidence",
    "checks/forge.mts:1: a test file is a regular .ts file: G8 does not read any other, and it could write the flow log itself",
    "checks/fs-checks.ts:1: a test may not import writeFileSync from node:fs: a test that can write files can write the flow log itself",
    "checks/fs-checks.ts:2: a test must import node:fs by name: a test that can write files can write the flow log itself",
    "checks/fs-checks.ts:3: a test must import node:fs by name: a test that can write files can write the flow log itself",
    "checks/fs-checks.ts:4: a test may not import node:fs/promises: a test that can write files can write the flow log itself",
    "checks/fs-checks.ts:5: a test may not import node:child_process: a test that can write files can write the flow log itself",
    "checks/fs-checks.ts:6: a test may not import mkdtempSync from node:fs: a test that can write files can write the flow log itself",
    "checks/fs-checks.ts:7: a test may not import rmSync from node:fs: a test that can write files can write the flow log itself",
    "checks/fs-checks.ts:8: a test may not use a dynamic import(): a test that can write files can write the flow log itself",
    "checks/fs-checks.ts:9: a test may not use process: a test that can write files can write the flow log itself",
    "checks/fs-checks.ts:9: a test may not use getBuiltinModule: a test that can write files can write the flow log itself",
    "checks/fs-checks.ts:10: a test may not use globalThis: a test that can write files can write the flow log itself",
    "checks/fs-checks.ts:11: a test must import node:fs by name: a test that can write files can write the flow log itself",
    "checks/fs-checks.ts:12: a test must import node:fs by name: a test that can write files can write the flow log itself",
    "checks/fs-checks.ts:13: a test may import a relative file only from src/, test/ or tools/verify/contracts.ts, tools/verify/flows.ts: a test that can write files can write the flow log itself",
    "checks/fs-checks.ts:14: a test must import node:fs by name: a test that can write files can write the flow log itself",
    "checks/fs-checks.ts:15: a test may not use JSON: a test that can write files can write the flow log itself",
    "checks/fs-checks.ts:16: a test's relative import is spelled with letters, digits, '.', '_', '-' and '/' only: a test that can write files can write the flow log itself",
    "checks/fs-checks.ts:17: a test may import a relative file only from src/, test/ or tools/verify/contracts.ts, tools/verify/flows.ts: a test that can write files can write the flow log itself",
    "checks/fs-checks.ts:19: a test imports node:test's default `test` only (review P2-D): a test that can write files can write the flow log itself",
    "checks/fs-checks.ts:20: a test imports node:test's default `test` only (review P2-D): a test that can write files can write the flow log itself",
    "checks/fs-checks.ts:21: a test may not declare types for a module or global: a test that can write files can write the flow log itself",
    'checks/price-checks.ts:6: an assertion inside an `if` can be skipped; assert the condition, then the value',
    'checks/price-checks.ts:8: an assertion inside an `if` can be skipped; assert the condition, then the value',
    "checks/run-checks.ts:3: a test may only call `test(...)` from node:test (review P2-H): a test that can write files can write the flow log itself",
    "checks/run-checks.ts:5: a test may only call `test(...)` from node:test (review P2-H): a test that can write files can write the flow log itself",
    "checks/run-checks.ts:6: a test may only call `test(...)` from node:test (review P2-H): a test that can write files can write the flow log itself",
    "checks/run-checks.ts:7: a test may only call `test(...)` from node:test (review P2-H): a test that can write files can write the flow log itself",
    'src/shop/domain/price.ts:1: `Price` is exported but no other src/ file imports it',
    'src/shop/domain/price.ts:4: a cast (`as`) needs a one-line reason in a comment on the line above',
    'src/shop/domain/price.ts:7: `unusedHelper` is exported but no other src/ file imports it',
    'src/shop/domain/price.ts:11: `testOnlyHelper` is exported but no other src/ file imports it',
    'src/shop/domain/price.ts:15: `UnnamedError` is exported but no other src/ file imports it',
    'src/shop/index.ts:2: `Price` is exported by a face but imported by nothing outside it',
  ])
})

// V-6 step 3: an import without `from` is not TypeScript, so the parser refuses its whole file; it has a fixture of
// its own, so that the other test-file findings above do not depend on it. V-6 step 4 (the DIVERGENCES row for
// fixtures/g8/unread/checks/import-checks.ts): G8 reads through the parser now, so the file fails as a whole (G8-scan)
// at the same line, where the hand lexer read it and rule 5 refused the import.
test('a test file G8 cannot read fails', () => {
  const base = path.join(fixtures, 'unread')
  const violations = checkStandards(path.join(base, 'src'), path.join(base, 'checks'), base)
  assert.deepEqual(violations.map((violation) => [violation.rule, violation.file, violation.line]), [['G8-scan', 'checks/import-checks.ts', 1]])
  assert.match(violations[0]?.message ?? '', /^cannot analyse file: /)
})

test('a cast with its reason, `as const`, renames, used exports, assert.fail, a test importing another name from main.ts and a test reading files pass', () => {
  assert.deepEqual(check('clean'), [])
})

cases.verifyInventory()
