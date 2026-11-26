// Every check runs Node with --disallow-code-generation-from-strings (package.json scripts, the
// worker VM's check runner, and CI with G7): eval and new Function from strings throw, however the
// code reached them. This test fails if a check runs without the flag.
import assert from 'node:assert/strict'
import test from 'node:test'

test('code generation from strings is disabled', () => {
  const make = Reflect.get(globalThis, 'Function') as (body: string) => unknown
  assert.throws(() => make('return 1'), EvalError)
})
