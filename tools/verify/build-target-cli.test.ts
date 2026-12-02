import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { validateLibraryConfig } from './engine/config.ts'
import { validateBuildPolicy } from './engine/policy-data.ts'
import { reviewedConfig, withConfigDirectory } from './engine/config-snapshot.ts'
import { BUILD_TARGET } from './repository-build-target.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const digest = (text: string) => createHash('sha256').update(text).digest('hex')

test('a pinned policy pair is read from the same directory through a checkout rename', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'policy-directory-'))
  const dir = path.join(root, 'policy')
  try {
    mkdirSync(dir)
    writeFileSync(path.join(dir, 'first.json'), 'true')
    writeFileSync(path.join(dir, 'second.json'), 'false')
    withConfigDirectory(root, 'policy', handle => {
      assert.equal(reviewedConfig(handle, 'first.json', digest('true')), true)
      renameSync(dir, path.join(root, 'previous'))
      mkdirSync(dir)
      writeFileSync(path.join(dir, 'second.json'), 'true')
      assert.equal(reviewedConfig(handle, 'second.json', digest('false')), false)
    })
    symlinkSync(dir, path.join(root, 'linked'), 'dir')
    assert.throws(() => withConfigDirectory(root, 'linked', () => true))
    symlinkSync(path.join(dir, 'second.json'), path.join(dir, 'link.json'))
    withConfigDirectory(root, 'policy', handle => {
      assert.throws(() => reviewedConfig(handle, 'link.json', digest('true')))
    })
  } finally { rmSync(root, { recursive: true, force: true }) }
})

function inStandaloneCheckout(check: (root: string, verifier: string) => void): void {
  const root = mkdtempSync(path.join(tmpdir(), 'build-target-'))
  const verifier = path.join(root, 'tools/verify')
  try {
    cpSync(import.meta.dirname, verifier, { recursive: true,
      filter: file => !['fixtures', 'migration', 'test-support'].includes(path.basename(file)) && !file.endsWith('.test.ts') })
    writeFileSync(path.join(root, 'package.json'), '{"type":"module"}')
    assert.equal(existsSync(path.join(root, 'node_modules')), false)
    check(root, verifier)
  } finally { rmSync(root, { recursive: true, force: true }) }
}

function runStandalone(root: string, entry: string, status: number): string {
  const result = spawnSync(process.execPath, ['--disallow-code-generation-from-strings', entry],
    { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
  if (result.error) throw result.error
  assert.equal(result.status, status, result.stdout + result.stderr)
  return result.stdout
}

test('the standalone pre-build CLI checks the CI target before selecting a tree', () => {
  inStandaloneCheckout((root, verifier) => {
    const real = path.join(root, BUILD_TARGET.root)
    const alternate = 'another/app'
    mkdirSync(path.dirname(real), { recursive: true })
    const adapter = path.join(verifier, 'repository-build-target.ts')
    const libraryPath = path.join(verifier, 'config/library.json')
    const policyPath = path.join(verifier, 'config/dotnet-build.json')
    const library = readFileSync(libraryPath, 'utf8')
    const policy = readFileSync(policyPath, 'utf8')
    const trusted = readFileSync(adapter, 'utf8')
    function run(status: number, message: string) {
      const stdout = runStandalone(root, path.join(verifier, 'dotnet-build-files.ts'), status)
      assert.ok(stdout.includes(message), stdout)
    }

    run(0, 'only the directories above it are checked')
    cpSync(path.join(repo, BUILD_TARGET.root), real, { recursive: true })
    run(0, 'dotnet build files: 0 violation(s)')

    const changed = validateLibraryConfig(JSON.parse(library))
    changed.roots.dotnet = alternate
    const redirected = JSON.stringify(changed)
    writeFileSync(libraryPath, redirected)
    run(1, 'build configuration differs from its reviewed snapshot')
    // Model a reviewed update to the policy bytes. The target selected by CI is an independent input.
    writeFileSync(adapter, trusted.replace(digest(library), digest(redirected)))
    run(1, 'configured .NET root differs from build target')
    cpSync(real, path.join(root, alternate), { recursive: true })
    run(1, 'configured .NET root differs from build target')

    writeFileSync(libraryPath, library)
    const missing = validateBuildPolicy(JSON.parse(policy), BUILD_TARGET.project)
    missing.pins = missing.pins.filter(pin => pin.path !== BUILD_TARGET.project)
    const unpinned = JSON.stringify(missing)
    writeFileSync(policyPath, unpinned)
    writeFileSync(adapter, trusted.replace(digest(policy), digest(unpinned)))
    run(1, 'the build target project must have a protected file pin')

    // A reviewed pin change must govern the tree read by the CLI itself.
    const revised = validateBuildPolicy(JSON.parse(policy), BUILD_TARGET.project)
    const targetPin = revised.pins.find(pin => pin.path === BUILD_TARGET.project)
    assert.ok(targetPin)
    targetPin.sha256 = '0'.repeat(64)
    const newPolicy = JSON.stringify(revised)
    writeFileSync(policyPath, newPolicy)
    writeFileSync(adapter, trusted.replace(digest(policy), digest(newPolicy)))
    run(1, BUILD_TARGET.root + '/' + targetPin.path + ':1: a protected build file (ADR 0005) differs from its pinned SHA-256')

    writeFileSync(policyPath, policy)
    writeFileSync(adapter, trusted)
    run(0, 'dotnet build files: 0 violation(s)')
  })
})

test('the standalone C# facades share the reviewed namespace policy for production and test files', () => {
  inStandaloneCheckout((root, verifier) => {
    const libraryPath = path.join(verifier, 'config/library.json')
    const library = readFileSync(libraryPath, 'utf8')
    const adapter = path.join(verifier, 'repository-build-target.ts')
    const probe = 'probe.mjs'
    mkdirSync(path.join(root, 'tests'))
    writeFileSync(path.join(root, 'tests/Example.cs'), 'using System.Text;')
    writeFileSync(path.join(root, probe), [
      "import { outsideNamespaces } from './tools/verify/dotnet-extract.ts'",
      "import { checkDotnetTests } from './tools/verify/dotnet-tests.ts'",
      "const names = outsideNamespaces('Example.cs', 'using System.Text;', []).map(x => x.name)",
      "const rules = checkDotnetTests('tests').map(x => x.rule)",
      'console.log(JSON.stringify([names, rules]))',
    ].join('\n'))
    assert.deepEqual(JSON.parse(runStandalone(root, probe, 0)), [[], []])

    const changed = validateLibraryConfig(JSON.parse(library))
    changed.dotnet.namespaces = changed.dotnet.namespaces.filter(name => name !== 'System.Text')
    const narrower = JSON.stringify(changed)
    writeFileSync(libraryPath, narrower)
    writeFileSync(adapter, readFileSync(adapter, 'utf8').replace(digest(library), digest(narrower)))
    assert.deepEqual(JSON.parse(runStandalone(root, probe, 0)), [['System.Text'], ['CS-test-reads-only']])
  })
})
