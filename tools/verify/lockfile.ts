// TypeScript review condition 6.15 (closes the gap in 6.1; D53): before `npm ci`, the lockfile and package.json
// may install exactly the reviewed typescript 6.0.3 tarball from the npm registry, and nothing else. Without
// it a pull request could swap the tarball (keeping the two hash-pinned JS files but changing the type
// definitions G7 reads), add packages, or point npm at a host it chooses. Plain Node, no package: it runs
// before anything is installed. Every list here is an allow-list, so an unknown key fails.
import { lstatSync, readFileSync } from 'node:fs'
import path from 'node:path'

/** Its id in tools/verify/rules.ts (D52). */
const RULE = 'G7-reviewed-install'
const TYPESCRIPT = 'node_modules/typescript'
const VERSION = '6.0.3'
const INTEGRITY = 'sha512-y2TvuxSZPDyQakkFRPZHKFm+KKVqIisdg9/CZwm9ftvKXLP8NRWj38/ODjNbr43SsoXqNuAisEf1GdCxqWcdBw=='
const RESOLVED = `https://registry.npmjs.org/typescript/-/typescript-${VERSION}.tgz`

const PACKAGE_KEYS = ['name', 'version', 'private', 'description', 'license', 'type', 'engines', 'scripts', 'devDependencies']
const LOCK_KEYS = ['name', 'version', 'lockfileVersion', 'requires', 'packages']
const ROOT_KEYS = ['name', 'version', 'license', 'devDependencies', 'engines']
const ENTRY_KEYS = ['version', 'resolved', 'integrity', 'dev', 'license', 'bin', 'engines']
const BIN = { tsc: 'bin/tsc', tsserver: 'bin/tsserver' }

// Files npm reads besides these two: npm-shrinkwrap.json takes precedence over package-lock.json (review
// P1-1), .npmrc changes the registry and the install, and npm also reads yarn.lock as a source of metadata.
const REFUSED_FILES = ['npm-shrinkwrap.json', '.npmrc', 'yarn.lock', 'pnpm-lock.yaml']

type Json = { [key: string]: unknown }

/** Is there anything at `file`: a file, a directory or a link, even a dangling one (lstat, not exists). */
function present(file: string): boolean {
  try {
    lstatSync(file)
    return true
  } catch {
    return false
  }
}

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The keys of `value` outside `allowed`, as problems named after `where`. */
function unknownKeys(where: string, value: Json, allowed: readonly string[]): string[] {
  return Object.keys(value).filter((key) => !allowed.includes(key)).map((key) => `${where}: key not allowed: ${key}`)
}

/** Exactly { typescript: "6.0.3" }. */
function devDependenciesProblems(where: string, value: unknown): string[] {
  if (!isObject(value) || Object.keys(value).length !== 1 || value.typescript !== VERSION) {
    return [`${where}: devDependencies must be exactly { "typescript": "${VERSION}" }`]
  }
  return []
}

function readJson(file: string): Json {
  const value: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!isObject(value)) throw new Error(`${path.basename(file)} is not a JSON object`)
  return value
}

/** Every reason the install in `repo` is not exactly the reviewed one; empty when it is. */
export function checkLockfile(repo: string): string[] {
  const problems: string[] = []
  for (const name of REFUSED_FILES) {
    if (present(path.join(repo, name))) problems.push(`${name}: not allowed (npm would read it instead of, or beside, package-lock.json)`)
  }

  const pkg = readJson(path.join(repo, 'package.json'))
  problems.push(...unknownKeys('package.json', pkg, PACKAGE_KEYS), ...devDependenciesProblems('package.json', pkg.devDependencies))

  const lock = readJson(path.join(repo, 'package-lock.json'))
  problems.push(...unknownKeys('package-lock.json', lock, LOCK_KEYS))
  if (lock.lockfileVersion !== 3) problems.push('package-lock.json: lockfileVersion must be 3')
  const packages = lock.packages
  if (!isObject(packages)) return [...problems, 'package-lock.json: packages is missing']
  const keys = Object.keys(packages).sort()
  if (keys.length !== 2 || keys[0] !== '' || keys[1] !== TYPESCRIPT) {
    problems.push(`package-lock.json: packages must be exactly "" and "${TYPESCRIPT}", found: ${keys.join(', ')}`)
  }

  const root = packages['']
  if (isObject(root)) {
    problems.push(...unknownKeys('package-lock.json root', root, ROOT_KEYS), ...devDependenciesProblems('package-lock.json root', root.devDependencies))
  } else {
    problems.push('package-lock.json: the root entry is missing')
  }

  const entry = packages[TYPESCRIPT]
  if (!isObject(entry)) return [...problems, `package-lock.json: ${TYPESCRIPT} is missing`]
  problems.push(...unknownKeys(`package-lock.json ${TYPESCRIPT}`, entry, ENTRY_KEYS))
  const expected: Array<[string, unknown]> = [['version', VERSION], ['resolved', RESOLVED], ['integrity', INTEGRITY], ['dev', true]]
  for (const [key, value] of expected) {
    if (entry[key] !== value) problems.push(`package-lock.json ${TYPESCRIPT}: ${key} must be ${JSON.stringify(value)}`)
  }
  if (entry.bin !== undefined && JSON.stringify(entry.bin) !== JSON.stringify(BIN)) {
    problems.push(`package-lock.json ${TYPESCRIPT}: bin must be ${JSON.stringify(BIN)}`)
  }
  return problems
}

if (import.meta.main) {
  const problems = checkLockfile(path.resolve(import.meta.dirname, '../..'))
  for (const problem of problems) console.log(`LOCKFILE [${RULE}] ${problem}`)
  console.log(`LOCKFILE: ${problems.length} problem(s)`)
  process.exitCode = problems.length > 0 ? 1 : 0
}
