import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { PARITY_EXCEPTIONS, checkParity, csharpNames, nodeTitles, type ParityResult } from './test-parity.ts'

const repo = path.resolve(import.meta.dirname, '../..')

function parityOf(
  files: Readonly<Record<string, string>>,
  exceptions: ReadonlyArray<{ title: string; reason: string }>,
): ParityResult {
  const dir = mkdtempSync(path.join(tmpdir(), 'test-parity-'))
  try {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
      writeFileSync(path.join(dir, file), text)
    }
    return checkParity(dir, exceptions)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const NODE_TEST = 'apps/node/test/lending/patron.test.ts'
const CSHARP_TEST = 'apps/dotnet/tests/Library.Tests/Scenarios/LendingPatronTests.cs'

function csharpTest(...names: string[]): string {
  return names.map((name) => `    [TestMethod(DisplayName = "${name}")]\n    public void Case() { }\n`).join('')
}

test('P9-6: every Node title with a C# test of the same name passes', () => {
  const result = parityOf({
    [NODE_TEST]: "import test from 'node:test'\n\ntest('S6: a patron places a hold', () => {})\ntest(\"S7: a hold\", () => {})\n",
    [CSHARP_TEST]: csharpTest('S6: a patron places a hold', 'S7: a hold', 'a C#-only rule'),
  }, [])
  assert.deepEqual(result, { violations: [], skipped: 0 })
})

test('P9-6: a Node title without a C# test fails at its file and line', () => {
  const result = parityOf({
    [NODE_TEST]: "import test from 'node:test'\n\ntest('S6: a patron places a hold', () => {})\ntest('S8: a hold expires', () => {})\n",
    [CSHARP_TEST]: csharpTest('S6: a patron places a hold'),
  }, [])
  assert.deepEqual(result.violations, [`${NODE_TEST}:4: no C# test has DisplayName "S8: a hold expires"`])
})

test('P9-6: escaped quotes in a title compare by their text', () => {
  const result = parityOf({
    [NODE_TEST]: `test('the patron\\'s hold', () => {})\ntest('a \\\\ b', () => {})\ntest('say "hi"', () => {})\n`,
    [CSHARP_TEST]: `[TestMethod(DisplayName = "the patron's hold")]\n[TestMethod(DisplayName = "a \\\\ b")]\n[TestMethod(DisplayName = "say \\"hi\\"")]\n`,
  }, [])
  assert.deepEqual(result.violations, [])
})

test('P9-6: an exception that matches no Node test, or that has a C# test, is stale and fails', () => {
  const result = parityOf({
    [NODE_TEST]: "test('closed when done', () => {})\ntest('ported now', () => {})\n",
    [CSHARP_TEST]: csharpTest('ported now'),
  }, [
    { title: 'closed when done', reason: 'C# closes them in [TestCleanup]' },
    { title: 'ported now', reason: 'was C#-less' },
    { title: 'gone', reason: 'the Node test was removed' },
  ])
  assert.deepEqual(result.violations, [
    'exception "ported now" has a C# test: remove it from PARITY_EXCEPTIONS',
    'exception "gone" matches no Node test: remove it from PARITY_EXCEPTIONS',
  ])
})

test('P9-6: a computed title is skipped and counted, and a .test( method is no test', () => {
  const titles = nodeTitles("test(`${name} ${kind}: due() order`, () => {})\ntest('a' + b, () => {})\nassert.ok(pattern.test(text))\ntest('kept', () => {})\n", 'x.ts')
  assert.deepEqual(titles, { titles: [{ title: 'kept', line: 4 }], skipped: 2, unreadable: [] })
})

test('#97: a port-contract title `${name}: <text>` is read as <text>; other template shapes stay skipped', () => {
  const titles = nodeTitles(
    "  test(`${name}: due() skips a sent row`, () => {})\n" +
      "  test(`${name}: a ${'b'} c`, () => {})\n" +
      "  test(`${name} due() order`, () => {})\n" +
      "  test(`${name}: a \\` b`, () => {})\n",
    'x.ts',
  )
  assert.deepEqual(titles, { titles: [{ title: 'due() skips a sent row', line: 1 }], skipped: 3, unreadable: [] })
})

test('#97: a port-contract title without a C# test of the same text fails', () => {
  const result = parityOf({
    'apps/node/test/support/port-contracts.ts': "import test from 'node:test'\n\nexport function outboxContract(name: string): void {\n  test(`${name}: due() skips a sent row`, () => {})\n}\n",
    [CSHARP_TEST]: csharpTest('due() skips a dead-lettered row'),
  }, [])
  assert.deepEqual(result, {
    violations: ['apps/node/test/support/port-contracts.ts:4: no C# test has DisplayName "due() skips a sent row"'],
    skipped: 0,
  })
})

test('P9-6: a non-ASCII character in a Node file reads back as itself', () => {
  const titles = nodeTitles("test('café and \u{1F600}', () => {})\n", 'x.ts')
  assert.deepEqual(titles.titles, [{ title: 'café and \u{1F600}', line: 1 }])
})

test('P9-6: a commented-out or computed C# name is not a C# test', () => {
  const names = csharpNames(
    '// [TestMethod(DisplayName = "commented")]\n' +
      '[TestMethod(DisplayName = "a" + "b")]\n' +
      '[TestMethod(DisplayName = $"held {count}")]\n' +
      '[TestMethod(DisplayName = "literal")]\n',
  )
  assert.deepEqual(names, ['literal'])
})

test('P9-6 review R6: test forms the gate cannot read are each a violation', () => {
  const found = nodeTitles([
    "import { describe, it } from 'node:test'",
    "describe('a group', () => {})",
    "it('a case', () => {})",
    "suite('a suite', () => {})",
    "test.skip('skipped', () => {})",
    "test('outer', (t) => t.test('a subtest', () => {}))",
    'const check = test',
    // A method with a computed argument (RegExp.test) is neither a test nor a refused form.
    'assert.ok(pattern.test(text))',
  ].join('\n'), 'x.ts')
  assert.deepEqual(found.titles, [{ title: 'outer', line: 6 }])
  assert.deepEqual(found.unreadable, [
    { line: 1, form: "a node:test import other than import test from 'node:test'" },
    { line: 2, form: 'describe(...)' },
    { line: 3, form: 'it(...)' },
    { line: 4, form: 'suite(...)' },
    { line: 5, form: 'test.skip' },
    { line: 6, form: ".test('...'), a subtest" },
    { line: 7, form: 'test used as a value' },
  ])
  const result = parityOf({ [NODE_TEST]: "import test from 'node:test'\n\ndescribe('a group', () => {})\n" }, [])
  assert.deepEqual(result.violations, [`${NODE_TEST}:3: a test form the parity gate cannot read: describe(...)`])
})

test("P9-6: the listed exceptions are the closing test, S-10, the Node recorder's three tests until J07-4 and the patron-profile HTTP tests until D-2", () => {
  assert.deepEqual(PARITY_EXCEPTIONS.map((exception) => exception.title), [
    'the contract databases are closed when done',
    "S-10: commons' table list matches the data contract",
    "G5/F5: recordFlow creates its flow's log empty at once, and empties it again when the flow is recorded again",
    'G5: recordFlow throws without a flowLog, and for a name that is not a flow name',
    'G5: the dispatcher records a delivery before its handler, again on a retry, and nothing for a held receipt or an unhandled event',
    'J07-3: a hold the policy rejects returns 422 with the policy reason and changes nothing',
    'J07-3: an open-ended hold leaves numberOfDays out, and a researcher may place one',
    'J07-3: a hold for a patron the library does not know returns 404',
    'J07-3: a malformed hold request returns 400 with a reason and changes nothing',
    'J07-3: an unknown route returns 404 and another method on the holds route returns 405',
    'J07-3: only a request on a route is recorded, from the request on',
    'J07-3: the same routes are served on a real socket',
  ])
})

// The real repository today: every Node test, the 17 port-contract tests included (#97), has a C# test of
// the same name or a listed exception, and no title is left computed.
test('P9-6: the real repository has a C# test for every Node test', () => {
  const result = checkParity(repo)
  assert.equal(result.skipped, 0)
  assert.deepEqual(result.violations, [])
})
