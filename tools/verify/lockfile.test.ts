// TypeScript review 6.15 (D53): the lockfile check passes the real repository and fails each way a pull
// request could change what `npm ci` installs.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { gateCases } from './test-support/gate-cases.ts'

import * as legacyLockfile from './lockfile.ts'

const cases = gateCases(import.meta.filename)
const test = cases.test
const checkLockfile = cases.entry(legacyLockfile.checkLockfile)

const repo = path.resolve(import.meta.dirname, '../..')

type Json = { [key: string]: unknown }

/** A copy of the real package.json and package-lock.json, changed by `change`, and the check's result. */
function checkChanged(change: (files: { pkg: Json; lock: Json; dir: string }) => void): string[] {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'lockfile-'))
  try {
    const pkg = JSON.parse(readFileSync(path.join(repo, 'package.json'), 'utf8')) as Json
    const lock = JSON.parse(readFileSync(path.join(repo, 'package-lock.json'), 'utf8')) as Json
    change({ pkg, lock, dir })
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg))
    writeFileSync(path.join(dir, 'package-lock.json'), JSON.stringify(lock))
    return checkLockfile(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function typescriptEntry(lock: Json): Json {
  return (lock.packages as Json)['node_modules/typescript'] as Json
}

test('6.15: the real package.json and package-lock.json install exactly the reviewed typescript', () => {
  assert.deepEqual(checkLockfile(repo), [])
  assert.deepEqual(checkChanged(() => {}), [])
})

test('6.15: a substitute tarball fails: another resolved URL, integrity, version or a link', () => {
  const cases: Array<[string, (entry: Json) => void, RegExp]> = [
    ['resolved', (entry) => { entry.resolved = 'https://example.test/typescript-6.0.3.tgz' }, /resolved must be/],
    ['integrity', (entry) => { entry.integrity = 'sha512-AAAA' }, /integrity must be/],
    ['version', (entry) => { entry.version = '6.0.4' }, /version must be/],
    ['link', (entry) => { entry.link = true }, /key not allowed: link/],
    ['install script', (entry) => { entry.hasInstallScript = true }, /key not allowed: hasInstallScript/],
    ['bin', (entry) => { entry.bin = { tsc: '../../x' } }, /bin must be/],
  ]
  for (const [name, change, message] of cases) {
    const problems = checkChanged(({ lock }) => change(typescriptEntry(lock)))
    assert.equal(problems.length, 1, name)
    assert.match(problems[0] ?? '', message, name)
  }
})

test('6.15: another package, workspaces, overrides or an .npmrc fails', () => {
  const lockExtra = checkChanged(({ lock }) => { (lock.packages as Json)['node_modules/left-pad'] = { version: '1.3.0' } })
  assert.match(lockExtra.join('\n'), /packages must be exactly/)
  const pkgDependency = checkChanged(({ pkg }) => { pkg.dependencies = { 'left-pad': '1.3.0' } })
  assert.match(pkgDependency.join('\n'), /package\.json: key not allowed: dependencies/)
  const overrides = checkChanged(({ pkg }) => { pkg.overrides = { typescript: '6.0.4' } })
  assert.match(overrides.join('\n'), /package\.json: key not allowed: overrides/)
  const workspaces = checkChanged(({ lock }) => { ((lock.packages as Json)[''] as Json).workspaces = ['x'] })
  assert.match(workspaces.join('\n'), /root: key not allowed: workspaces/)
  const devRange = checkChanged(({ pkg }) => { pkg.devDependencies = { typescript: '^6.0.3' } })
  assert.match(devRange.join('\n'), /devDependencies must be exactly/)
  for (const name of ['.npmrc', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml']) {
    const problems = checkChanged(({ dir }) => { writeFileSync(path.join(dir, name), '{}\n') })
    assert.deepEqual(problems, [`${name}: not allowed (npm would read it instead of, or beside, package-lock.json)`], name)
  }
})

test('6.15: the lockfile version, the dev flag and a missing or malformed lockfile fail', () => {
  assert.match(checkChanged(({ lock }) => { lock.lockfileVersion = 2 }).join('\n'), /lockfileVersion must be 3/)
  assert.match(checkChanged(({ lock }) => { typescriptEntry(lock).dev = false }).join('\n'), /dev must be true/)
  assert.match(checkChanged(({ lock }) => { delete lock.packages }).join('\n'), /packages is missing/)
  assert.match(checkChanged(({ pkg }) => { pkg.packageManager = 'npm@11.0.0' }).join('\n'), /key not allowed: packageManager/)
  const dir = mkdtempSync(path.join(os.tmpdir(), 'lockfile-'))
  try {
    writeFileSync(path.join(dir, 'package.json'), readFileSync(path.join(repo, 'package.json'), 'utf8'))
    writeFileSync(path.join(dir, 'package-lock.json'), '[]')
    assert.throws(() => checkLockfile(dir), /package-lock\.json is not a JSON object/)
    writeFileSync(path.join(dir, 'package-lock.json'), '{')
    assert.throws(() => checkLockfile(dir), SyntaxError)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

cases.verifyInventory()
