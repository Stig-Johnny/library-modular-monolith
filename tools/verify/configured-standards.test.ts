import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { readConfigFile } from './engine/config-data.ts'
import { validateLibraryConfig } from './engine/config.ts'
import { configuredStandards } from './engine/node-standards.ts'

function newsroomPolicy() {
  const policy = validateLibraryConfig(readConfigFile(import.meta.dirname, 'migration/newsroom-policy.json'))
  policy.node.tests.builtins.push('node:fs')
  policy.node.tests.readers.push('existsSync')
  policy.node.tests.supportExtra.push('mkdtempSync')
  return validateLibraryConfig(policy)
}

test('renamed source and test roots, entry, all face names, writer and support file govern G8', () => {
  const policy = newsroomPolicy()
  const root = mkdtempSync(path.join(tmpdir(), 'newsroom-standards-'))
  const src = path.join(root, 'product/code')
  const tests = path.join(root, 'quality/checks')
  function write(directory: string, file: string, contents: string) {
    const target = path.join(directory, file)
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, contents)
  }
  function check(config = policy) {
    return configuredStandards(validateLibraryConfig(config))(src, tests, root)
  }
  try {
    const faces = ['shared-core/public.ts', 'dispatch/feed.ts', 'edition/press.ts', 'edition/drafts/work.ts']
    for (const [i, file] of faces.entries()) write(src, file, 'export const item' + i + ' = 1\n')
    write(src, 'launch.ts', faces.map((file, i) => "import { item" + i + " } from './" + file + "'").join('\n') +
      '\nexport const mode = 1\nexport const recordTrace = 2\n')
    // A component face and an ordinary file in another module may share a basename.
    write(src, 'dispatch/core/work.ts', 'export const localStory = 1\n')
    write(src, 'dispatch/core/editor.ts', "import { localStory } from './work.ts'\n")
    write(root, 'audit/flows.ts', 'export const report = 1\n')
    write(tests, 'helpers/news.ts', "import { mkdtempSync } from 'node:fs'\n")
    write(tests, 'mode.test.ts', "import { mode } from '../../product/code/launch.ts'\n" +
      "import { report } from '../../audit/flows.ts'\nimport { existsSync } from 'node:fs'\n")
    assert.deepEqual(check(), [])

    // Change only policy. The unmodified support and test now identify the two withdrawn grants.
    const restricted = structuredClone(policy)
    restricted.node.tests.support = 'helpers/other.ts'
    restricted.node.tests.tools = []
    const denied = check(restricted)
    assert.deepEqual(denied.map(v => [v.file, v.line, v.rule]), [
      ['quality/checks/helpers/news.ts', 1, 'G8-test-reads-only'],
      ['quality/checks/mode.test.ts', 2, 'G8-test-reads-only'],
    ])
    assert.match(denied[0]?.message ?? '', /mkdtempSync/)
    assert.match(denied[1]?.message ?? '', /only from code\/ or checks\//)

    // Source-only changes. Each import from a face now comes from its own directory.
    write(src, 'launch.ts', 'export const mode = 1\nexport const recordTrace = 2\n')
    for (const [i, file] of faces.entries()) {
      write(src, path.join(path.dirname(file), 'internal.ts'), "import { item" + i + " } from './" + path.basename(file) + "'\n")
    }
    write(src, 'dispatch/core/work.ts', 'export const localStory = 1\nexport const unusedDraft = 2\n')
    write(src, 'nested/launch.ts', 'export const unseen = 1\n')
    write(tests, 'mode.test.ts', "import { recordTrace as writer } from '../../product/code/launch.ts'\n" +
      "export * from '../../product/code/launch.ts'\nimport { mkdtempSync } from 'node:fs'\n" +
      "import '../../audit/internal.ts'\nimport 'node:os'\n")
    const findings = check()
    assert.deepEqual(findings.filter(v => v.rule === 'G8-unused-export' && v.message.includes('by a face'))
      .map(v => v.file), faces.map(file => 'product/code/' + file).sort())
    assert.deepEqual(findings.filter(v => v.file === 'product/code/dispatch/core/work.ts').map(v => [v.line, v.message]),
      [[2, '`unusedDraft` is exported but no other code/ file imports it']])
    assert.deepEqual(findings.filter(v => v.file.endsWith('/nested/launch.ts')).map(v => v.message),
      ['`unseen` is exported but no other code/ file imports it'])
    const testFindings = findings.filter(v => v.file === 'quality/checks/mode.test.ts')
    assert.deepEqual(testFindings.map(v => [v.rule, v.line]), [
      ['G8-flow-log-writer', 1], ['G8-flow-log-writer', 2], ['G8-test-reads-only', 3],
      ['G8-test-reads-only', 4], ['G8-test-reads-only', 5],
    ])
    assert.match(testFindings[0]?.message ?? '', /launch\.ts's flow log writer \(`recordTrace`/)
    assert.match(testFindings[2]?.message ?? '', /mkdtempSync/)
    assert.match(testFindings[3]?.message ?? '', /code\/, checks\/ or audit\/flows\.ts/)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('Node test permission grants can select only reviewed builtins, readers, support operations and facades', () => {
  const policy = newsroomPolicy()
  for (const [field, value] of [
    ['builtins', 'node:child_process'], ['readers', 'writeFileSync'], ['readers', 'mkdtempSync'],
    ['supportExtra', 'writeFileSync'], ['tools', 'audit/extra.ts'], ['tools', 'audit/nested/flows.ts'],
  ] as const) {
    const changed = structuredClone(policy)
    changed.node.tests[field].push(value)
    assert.throws(() => validateLibraryConfig(changed), /Node test .*: unknown reference/)
  }
})
