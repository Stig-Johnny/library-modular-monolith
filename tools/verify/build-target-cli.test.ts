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

test('the standalone pre-build CLI checks the CI target before selecting a tree', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'build-target-'))
  const verifier = path.join(root, 'tools/verify')
  const real = path.join(root, BUILD_TARGET.root)
  const alternate = 'another/app'
  try {
    cpSync(import.meta.dirname, verifier, { recursive: true,
      filter: file => !['fixtures', 'migration', 'test-support'].includes(path.basename(file)) && !file.endsWith('.test.ts') })
    writeFileSync(path.join(root, 'package.json'), '{"type":"module"}')
    mkdirSync(path.dirname(real), { recursive: true })
    const adapter = path.join(verifier, 'repository-build-target.ts')
    const libraryPath = path.join(verifier, 'config/library.json')
    const policyPath = path.join(verifier, 'config/dotnet-build.json')
    const library = readFileSync(libraryPath, 'utf8')
    const policy = readFileSync(policyPath, 'utf8')
    const trusted = readFileSync(adapter, 'utf8')
    function run(status: number, message: string) {
      const result = spawnSync(process.execPath, ['--disallow-code-generation-from-strings', path.join(verifier, 'dotnet-build-files.ts')],
        { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
      if (result.error) throw result.error
      assert.equal(result.status, status, result.stdout + result.stderr)
      assert.ok(result.stdout.includes(message), result.stdout)
    }

    assert.equal(existsSync(path.join(root, 'node_modules')), false)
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
    writeFileSync(policyPath, policy)
    writeFileSync(adapter, trusted)
    run(0, 'dotnet build files: 0 violation(s)')
  } finally { rmSync(root, { recursive: true, force: true }) }
})
