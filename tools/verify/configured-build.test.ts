import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { validateLibraryConfig } from './engine/config.ts'
import { readConfigFile } from './engine/config-data.ts'
import { configuredBuild } from './engine/dotnet-build.ts'
import { validateBuildPolicy } from './engine/policy-data.ts'
import { compareOutcomes } from './test-support/gate-cases.ts'

const config = validateLibraryConfig(readConfigFile(import.meta.dirname, 'migration/newsroom-policy.json'))
const target = 'specs/News.Specs/News.Specs.csproj'
const project = '<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><PackageReference Include="News.Formatting" Version="1.2.3" /></ItemGroup></Project>'
const checksum = (text: string) => createHash('sha256').update(text).digest('hex')
const packageHash = 'A'.repeat(86) + '=='
const lock = JSON.stringify({ version: 1, dependencies: {
  'net10.0': { 'News.Formatting': { type: 'Direct', resolved: '1.2.3', contentHash: packageHash } },
} })
const lockPath = 'specs/News.Specs/packages.lock.json'

function newsroomBuild() {
  return validateBuildPolicy({
    schemaVersion: 1, framework: 'net10.0',
    pins: [{ path: target, sha256: checksum(project) }, { path: lockPath, sha256: checksum(lock) }],
    packages: [{ id: 'News.Formatting', version: '1.2.3', contentHash: packageHash, direct: true }],
    placement: {
      factorySuffix: 'Store.cs', internalsFile: 'Friend.cs', deferredWorkFile: 'Jobs.cs', deferredWorkTypes: ['Task'],
      sqlTextFiles: ['Statement.cs', 'Guard.cs'], sqlTextType: 'Statement', appendLiteral: 'AddText',
      appendFormatted: 'AddValue', driverFile: 'WireConnection.cs', driverType: 'WireConnection', open: 'Connect',
    },
  }, target)
}

test('C# build placement recognizes newsroom projects, grants and its unknown-project naming convention', () => {
  const { checkCSharpPlacement: inspect } = configuredBuild(config, newsroomBuild())
  const code = 'db.Send("one"); db.Compile("two"); WireConnection.Connect();'
  for (const file of ['ports/News.Wire/WireStore.cs', 'ports/News.Press/PressVault.cs', 'ports/News.Other/OtherStore.cs']) {
    assert.deepEqual(inspect(file, code), [], file)
  }
  for (const file of ['ports/News.Core/CoreStore.cs', 'ports/News.Press/PressStore.cs',
    'ports/News.Other2/Other2Store.cs', 'ports/News.Other/Sub/OtherStore.cs']) {
    const findings = inspect(file, code)
    assert.equal(findings.length, 4)
    assert.ok(findings.every(row => row.rule === 'CS-sql-placement'), file)
  }
  assert.deepEqual(inspect('ports/News.Wire/WireStore.cs', 'db.Send("one");'), [])
  assert.equal(inspect('ports/News.Wire/WireStore.cs', 'db.Send(text);')[0]?.rule, 'CS-sql-placement')

  const attribute = '[assembly: InternalsVisibleTo("News.Specs")]'
  assert.deepEqual(inspect('ports/News.Other/Friend.cs', attribute), [])
  assert.equal(inspect('ports/News.Core/Friend.cs', attribute)[0]?.rule, 'CS-internals')
  assert.equal(inspect('ports/News.Other/Friend.cs', attribute.replace('News.Specs', 'Other.Tests'))[0]?.rule, 'CS-internals')

  assert.deepEqual(inspect('ports/News.Core/Jobs.cs', 'Task'), [])
  assert.equal(inspect('ports/News.Core/Jobs.cs', 'ValueTask')[0]?.rule, 'CS-synchronous')
  assert.deepEqual(inspect('ports/News.Core/Statement.cs', 'Statement'), [])
  assert.ok(inspect('ports/News.Core/Other.cs', 'Statement')[0]?.message.includes('store.Query'))
  assert.deepEqual(inspect('ports/News.Core/WireConnection.cs', 'SqliteConnection'), [])
  assert.ok(inspect('ports/News.Core/Other.cs', 'SqliteConnection')[0]?.message.includes('News.Core/WireConnection.cs'))
})

test('the configured tree binds protected hashes and distinguishes direct packages from lock-file approvals', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'newsroom-build-'))
  try {
    mkdirSync(path.join(root, 'specs/News.Specs'), { recursive: true })
    writeFileSync(path.join(root, target), project)
    writeFileSync(path.join(root, lockPath), lock)
    const policy = newsroomBuild()
    const original = configuredBuild(config, policy)
    assert.deepEqual(original.checkDotnetTree(root), [])
    const [pin] = policy.pins
    assert.ok(pin)
    pin.sha256 = '0'.repeat(64)
    const changed = configuredBuild(config, policy)
    const findings = changed.checkDotnetTree(root)
    assert.deepEqual(findings.map(({ file, rule }) => ({ file, rule })), [{ file: target, rule: 'NET-pin' }])
    const differences: string[] = []
    assert.throws(() => compareOutcomes('protected hash', () => original.checkDotnetTree(root), () => findings, differences),
      /gate results differ/)
    assert.deepEqual(differences, ['protected hash'])

    const [pkg] = policy.packages
    assert.ok(pkg)
    pkg.direct = false
    const indirect = configuredBuild(config, policy)
    assert.equal(indirect.checkProject(project, () => false).length, 1)
    assert.deepEqual(indirect.checkLockFile(lock), [])
    pkg.contentHash = 'B'.repeat(85) + 'A=='
    assert.ok(configuredBuild(config, policy).checkLockFile(lock)[0]?.includes('contentHash'))
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('the build refusal names the dotfiles pinned in this repository', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'newsroom-dotfiles-'))
  try {
    const policy = newsroomBuild()
    mkdirSync(path.join(root, path.dirname(target)), { recursive: true })
    writeFileSync(path.join(root, target), project)
    writeFileSync(path.join(root, lockPath), lock)
    writeFileSync(path.join(root, '.unlisted'), '')
    function expectDotfile(message: string) {
      assert.deepEqual(configuredBuild(config, policy).checkDotnetTree(root), [
        { file: '.unlisted', line: 1, rule: 'NET-tree', message },
      ])
    }
    expectDotfile('no dotfiles are allowed in managed (D31)')
    for (const [file, message] of [
      ['specs/News.Specs/.format', 'the only dotfile in managed is the pinned specs/News.Specs/.format (D31)'],
      ['.rules', 'the only dotfiles in managed are the pinned .rules and specs/News.Specs/.format (D31)'],
    ] as const) {
      writeFileSync(path.join(root, file), 'reviewed')
      policy.pins.push({ path: file, sha256: checksum('reviewed') })
      expectDotfile(message)
    }
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('the pre-build binding rejects a renamed open method that collides with statement execution', () => {
  const policy = newsroomBuild()
  policy.placement.open = config.dotnet.bindings.execute
  assert.throws(() => configuredBuild(config, policy), /duplicate entry/)
})

test('an open method must differ from the owner-list method in the other policy document', () => {
  const policy = newsroomBuild()
  policy.placement.open = config.dotnet.bindings.createOwner
  assert.throws(() => configuredBuild(config, policy), /C# factory owner and open methods: duplicate entry/)
})

test('the configured build checks each ancestor of a nested root in repository order', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'newsroom-ancestors-'))
  try {
    const nested = validateLibraryConfig({ ...config, roots: { ...config.roots, dotnet: 'release/local/managed' } })
    mkdirSync(path.join(root, 'release/local'), { recursive: true })
    for (const file of ['global.json', 'release/NuGet.Config', 'release/local/Directory.Build.props']) {
      writeFileSync(path.join(root, file), '')
    }
    const ancestors = configuredBuild(nested, newsroomBuild()).checkAncestors(root)
    assert.deepEqual(ancestors.map(row => row.file), ['global.json', 'release/NuGet.Config', 'release/local/Directory.Build.props'])
    assert.ok(ancestors.every(row => row.rule === 'NET-ancestor' && row.message.includes('release/local/managed')))
  } finally { rmSync(root, { recursive: true, force: true }) }
})
