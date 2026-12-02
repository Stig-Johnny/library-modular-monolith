import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { loadContracts } from './contracts.ts'
import { parseConfigJson, readConfigFile, relativePath } from './engine/config-data.ts'
import { validateConfigContracts, validateLibraryConfig } from './engine/config.ts'
import { WEB_PARTICIPANTS } from './fixtures/v7-legacy/flows.ts'
import { MODULES } from './fixtures/v7-legacy/g3-events.ts'
import { locate } from './fixtures/v7-legacy/layout.ts'
import { BUILD_TARGET, loadRepositoryConfig } from './repository-config.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const configDirectory = 'tools/verify/config'
const libraryFile = configDirectory + '/library.json'
const fresh = () => validateLibraryConfig(readConfigFile(repo, libraryFile))

test('V-7: quoted punctuation is data and escaped duplicate keys are detected in their own object', () => {
  const valid = String.raw`{"text":"{\"key\":7}","rows":[{"a":1},{"a":2}]}`
  assert.deepEqual(parseConfigJson(valid), { text: '{"key":7}', rows: [{ a: 1 }, { a: 2 }] })
  for (const duplicate of [
    '{"id":0,"id":1}',
    '{"x":[{"\\u0069d":0,"id":1}]}',
    '{"a":{"x":1},"\\u0061":2}',
  ]) assert.throws(() => parseConfigJson(duplicate), /duplicate configuration key/)
  assert.throws(() => parseConfigJson('{"x":1,}'), SyntaxError)
})

test('V-7: config paths stay under the supplied checkout through real directories', () => {
  for (const file of ['/main', '../outside', 'a/../b', 'a/./b', 'a//b', '', 'c:\\root', 'file:///path', 'bad\nfile']) {
    assert.throws(() => relativePath(file, 'fixture'), /relative path/)
  }
  const folder = mkdtempSync(path.join(tmpdir(), 'config-path-'))
  try {
    mkdirSync(path.join(folder, 'data'))
    writeFileSync(path.join(folder, 'data', 'value.json'), 'true')
    symlinkSync('data', path.join(folder, 'linked-dir'))
    symlinkSync('data/value.json', path.join(folder, 'linked-file'))
    assert.equal(readConfigFile(folder, 'data/value.json'), true)
    for (const name of ['linked-dir/value.json', 'linked-file', 'data', 'missing']) {
      assert.throws(() => readConfigFile(folder, name))
    }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('V-7: the schema rejects unknown fields, missing roles, duplicate IDs and invalid references', () => {
  const original = fresh()
  assert.throws(() => validateLibraryConfig({ ...original, disabled: true }), /unknown field/)
  assert.throws(() => validateLibraryConfig({ ...original, schemaVersion: 2 }), /schema version/)
  assert.throws(() => validateLibraryConfig({ ...original, modules: { kernel: original.modules.kernel } }), /missing field/)
  const variants = [
    (c: typeof original) => { c.node.bindings.sqlTag = 'bad-name' },
    (c: typeof original) => { c.node.bindings.sqlTag = c.node.bindings.execute },
    (c: typeof original) => { c.node.bindings.sqlTag = c.node.bindings.prepare },
    (c: typeof original) => {
      for (const module of c.modules.domains) {
        if ('component' in module.layout) module.layout.component = 'unknown'
      }
    },
    (c: typeof original) => { c.modules.kernel.id = c.modules.composition.id },
    (c: typeof original) => { c.modules.domains = [] },
    (c: typeof original) => { c.roots.nodeTests = c.roots.nodeSource },
    (c: typeof original) => { c.dotnet.testAssembly = c.modules.kernel.dotnetProject },
    (c: typeof original) => { c.dotnet.rootAllowances = [{ module: c.modules.kernel.id, targets: [] }] },
    (c: typeof original) => { c.node.factoryTypeImporterLayer = 'unknown' },
    (c: typeof original) => { c.flows.webParticipants = ['unknown'] },
    (c: typeof original) => { c.node.tests.tools = ['unreviewed/helper.ts'] },
    (c: typeof original) => {
      for (const module of c.modules.domains) {
        if ('components' in module.layout) module.layout.dotnetComponentOrder.pop()
      }
    },
    (c: typeof original) => {
      const first = c.modules.domains[0]
      assert.ok(first)
      first.nodeFactory = first.nodeFace
    },
  ]
  for (const mutate of variants) {
    const changed = structuredClone(original)
    mutate(changed)
    assert.throws(() => validateLibraryConfig(changed))
  }
  original.node.builtins.composition = []
  assert.deepEqual(validateLibraryConfig(original).node.builtins.composition, [])
})

test('V-7: contract references resolve without inspecting an implementation', () => {
  const config = fresh()
  const contracts = loadContracts(path.join(repo, config.roots.contracts))
  validateConfigContracts(config, contracts)
  config.contracts.events = 'undeclared-diagram'
  assert.throws(() => validateConfigContracts(config, contracts), /missing flowchart: undeclared-diagram/)
  const undeclared = fresh()
  undeclared.modules.kernel.id = 'undeclared'
  assert.throws(() => validateConfigContracts(undeclared, contracts), /unknown reference undeclared/)
})

test('V-7: each configured Node path matches the role and owner read by the old gate', () => {
  const config = loadRepositoryConfig(repo).library
  const root = path.join(repo, config.roots.nodeSource)
  function check(file: string, module: string, component: string | null, role: NonNullable<ReturnType<typeof locate>>['role'], layer: string | null = null) {
    assert.deepEqual(locate(path.join(root, file), root), { module, component, role, layer }, file)
  }
  const { composition, kernel, domains } = config.modules
  check(composition.nodeEntry, composition.id, null, 'main')
  check(path.join(kernel.nodeDirectory, kernel.nodeFace), kernel.id, null, 'face')
  assert.deepEqual(domains.map(module => module.id), MODULES)
  assert.deepEqual(config.flows.webParticipants, [...WEB_PARTICIPANTS])
  for (const module of domains) {
    const at = (name: string) => path.join(module.nodeDirectory, name)
    check(at(module.nodeManifest), module.id, null, 'manifest')
    check(at(module.nodeFactory), module.id, null, 'factory')
    const binding = module.layout
    if ('component' in binding) {
      check(at(module.nodeFace), module.id, binding.component, 'face')
      for (const layer of config.layers) {
        check(at(layer.nodeDirectory + '/example.ts'), module.id, binding.component, 'layer', layer.id)
      }
    } else {
      check(at(module.nodeFace), module.id, binding.root, 'root')
      assert.deepEqual(binding.components.map(c => c.id), ['patron', 'book', 'dailysheet', 'patronprofile'])
      assert.deepEqual(binding.dotnetComponentOrder, ['book', 'patron', 'dailysheet', 'patronprofile'])
      for (const part of binding.components) {
        check(at(part.nodeDirectory + '/' + binding.nodeComponentFace), module.id, part.id, 'face')
        for (const layer of config.layers) {
          check(at(path.join(part.nodeDirectory, layer.nodeDirectory, 'example.ts')), module.id, part.id, 'layer', layer.id)
        }
      }
    }
  }
})

test('V-7: configured grants reproduce the private legacy tables entry for entry', () => {
  const { node, dotnet } = fresh()
  // Inspect the frozen literal tables without exposing them as production APIs. This accepts
  // only an array of quoted strings; a change to the old representation requires review.
  function legacyTable(file: string, name: string): string[] {
    const source = readFileSync(path.join(import.meta.dirname, 'fixtures/v7-legacy', file), 'utf8')
    const match = new RegExp('^const ' + name + '(?:\\s*:[^=\\n]+)?\\s*=\\s*(?:new Set\\()?\\[([^\\]]*)\\]', 'm').exec(source)
    const contents = match?.[1]
    assert.ok(contents && /^\s*'[^'\\]*'(?:\s*,\s*'[^'\\]*')*\s*,?\s*$/.test(contents), file + ': ' + name)
    return [...contents.matchAll(/'([^'\\]*)'/g)].map(item => item[1] ?? '')
  }
  assert.deepEqual(node.tests.builtins, legacyTable('g8-standards.ts', 'TEST_BUILTINS'))
  assert.deepEqual(node.tests.readers, legacyTable('g8-standards.ts', 'TEST_FS_NAMES'))
  assert.deepEqual(node.tests.tools, legacyTable('g8-standards.ts', 'TEST_TOOLS'))
  assert.deepEqual(node.factoryTransactions, legacyTable('g4-data.ts', 'TRANSACTION_CONTROLS'))
  assert.deepEqual(dotnet.namespaces, legacyTable('dotnet-extract.ts', 'ALLOWED_NAMESPACES'))
  assert.deepEqual(dotnet.mainFileTypes, legacyTable('dotnet-extract.ts', 'MAIN_FILE_TYPES'))
  assert.deepEqual(dotnet.tests.namespaces, legacyTable('dotnet-tests.ts', 'TEST_MICROSOFT'))
  assert.deepEqual([dotnet.bindings.publishes, dotnet.bindings.handles], legacyTable('dotnet-extract.ts', 'MANIFEST_MEMBERS'))
})

/** Both fields must come from the same CI step that actually invokes the reviewed build command. */
function ciBuildTarget(workflow: string) {
  const steps = workflow.split(/^      - /m)
  const command = /^          "\$RUNNER_TEMP\/dotnet\/dotnet" build (\S+) /m
  const builds = steps.filter(step => command.test(step))
  assert.equal(builds.length, 1)
  const build = builds[0]
  assert.ok(build)
  return { root: /^        working-directory: (\S+)$/m.exec(build)?.[1], project: command.exec(build)?.[1] }
}

test('V-7: the production adapter checks the root and project selected for build', () => {
  const config = loadRepositoryConfig(repo)
  const ci = readFileSync(path.join(repo, '.github/workflows/ci.yml'), 'utf8')
  assert.deepEqual(ciBuildTarget(ci), BUILD_TARGET)
  const changedBuild = ci.replace(/(      - name: Build [^\n]*\n        working-directory: )[^\n]+/, '$1another/app')
  assert.ok(changedBuild.includes('working-directory: ' + BUILD_TARGET.root + '\n'), 'test step still uses the original root')
  assert.deepEqual(ciBuildTarget(changedBuild), { root: 'another/app', project: BUILD_TARGET.project })
  assert.ok(config.build.pins.some(pin => pin.path === BUILD_TARGET.project))
  const folder = mkdtempSync(path.join(tmpdir(), 'config-target-'))
  try {
    const dir = path.join(folder, configDirectory)
    mkdirSync(dir, { recursive: true })
    const wrong = fresh()
    wrong.roots.dotnet = 'another/app'
    writeFileSync(path.join(folder, libraryFile), JSON.stringify(wrong))
    for (const exists of [false, true]) {
      if (exists) mkdirSync(path.join(folder, wrong.roots.dotnet), { recursive: true })
      assert.throws(() => loadRepositoryConfig(folder), /root differs from build target/)
    }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})
