import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { REFLECTION, codeView, csTokens, lineAt, type CsToken } from './dotnet-code.ts'
import { FILE_TYPES, NATIVE_WORDS, filesUnder, type DotnetViolation } from './dotnet-extraction.ts'
import type { LibraryConfig } from './config.ts'
import type { validateBuildPolicy } from './policy-data.ts'

export type NamespaceCheck = (file: string, text: string, allowed: readonly string[]) => Array<{ offset: number; name: string }>

type TestPolicy = {
  pinned: ReadonlySet<string>
  namespaces: readonly string[]
  namespaceAdvice: string
  memberAdvice: string
  outsideNamespaces: NamespaceCheck
  allowedUse(file: string, tokens: readonly CsToken[], index: number, type: string): boolean
}

const FILE_RECEIVERS = new Set(['File', 'Path', 'Directory'])
/** What every finding ends with: why the rule exists. */
const WHY = 'a test that can write files can write the flow log itself (G5, D50)'

/** Words a test may not use anywhere, even after `.`, each with what it reaches. */
const REFUSED_WORDS: ReadonlyMap<string, string> = new Map([
  ...[...FILE_TYPES.filter((type) => !FILE_RECEIVERS.has(type)), 'FileSystemInfo', 'RandomAccess'].map((word): [string, string] => [word, 'a file type']),
  ...['Process', 'ProcessStartInfo', 'Environment'].map((word): [string, string] => [word, 'a process or the environment']),
  // The build-file gate's reflection list, and the names a test reaches a private member or another type by.
  ...[...REFLECTION, 'Reflection', 'Assembly', 'AppDomain', 'AppContext', 'GetType', 'MethodInfo', 'PropertyInfo', 'FieldInfo',
    'MemberInfo', 'ConstructorInfo', 'MakeGenericMethod', 'MakeGenericType', 'CreateDelegate'].map((word): [string, string] => [word, 'reflection']),
  ...[...NATIVE_WORDS].map((word): [string, string] => [word, 'P/Invoke']),
])

/** The index after the bracket that closes the `(` at `open`; tokens.length when it is never closed. */
export function afterCall(tokens: readonly CsToken[], open: number): number {
  let depth = 0
  for (let at = open; at < tokens.length; at += 1) {
    const value = tokens[at]?.value
    if (value === '(') depth += 1
    if (value !== ')') continue
    depth -= 1
    if (depth === 0) return at + 1
  }
  return tokens.length
}

export function bindTestReader(policy: TestPolicy) {
  /** The findings of one test file, `file` relative to the supplied test tree. */
  function testFileViolations(file: string, text: string): DotnetViolation[] {
    const at = (offset: number, message: string): DotnetViolation =>
      ({ rule: 'CS-test-reads-only', file, line: lineAt(text, offset), message: `${message}: ${WHY}` })
    const tokens = csTokens(codeView(text).replace(/@(?=[A-Za-z_])/g, ' '))
    const violations = policy.outsideNamespaces(file, text, policy.namespaces).map(({ offset, name }) =>
      at(offset, `a test may not use ${name} (System names only from the namespaces G2 allows; ${policy.namespaceAdvice})`))
    tokens.forEach((token, index) => {
      if (!token.word) return
      const refused = REFUSED_WORDS.get(token.value)
      const previous = tokens[index - 1]?.value
      if (refused !== undefined) {
        violations.push(at(token.offset, `a test may not use ${token.value} (${refused})`))
      } else if (FILE_RECEIVERS.has(token.value) && previous !== '.' && previous !== '?.' && !policy.allowedUse(file, tokens, index, token.value)) {
        const member = tokens[index + 1]?.value === '.' ? `.${tokens[index + 2]?.value ?? ''}` : ''
        violations.push(at(token.offset, `a test may use only ${policy.memberAdvice}, not ${token.value}${member}`))
      }
    })
    return violations.sort((left, right) => left.line - right.line)
  }

  /** The C# test rule over `testsDir` (the supplied test tree); each finding's file is relative to it. */
  function checkDotnetTests(testsDir: string): DotnetViolation[] {
    if (!existsSync(testsDir)) return []
    return filesUnder(testsDir, '.cs')
      .filter((file) => !policy.pinned.has(file))
      .flatMap((file) => testFileViolations(file, readFileSync(path.join(testsDir, file), 'utf8')))
  }
  return checkDotnetTests
}

function list(names: readonly string[]): string {
  return names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names.join('')
}

/** Bind the original test scanner to the configured library's test directory, support and reader grants. */
export function configuredDotnetTests(config: LibraryConfig, build: Pick<ReturnType<typeof validateBuildPolicy>, 'pins'>, outsideNamespaces: NamespaceCheck) {
  const tests = config.dotnet.tests
  const allowed = new Set(tests.readers)
  const { support, supportCreate, supportDelete, requiredResultMember } = tests
  const testPrefix = config.roots.dotnetTests + '/'
  const pinned = new Set(build.pins.filter(pin => pin.path.startsWith(testPrefix) && pin.path.endsWith('.cs'))
    .map(pin => pin.path.slice(testPrefix.length)))
  const names = tests.namespaces.map(name => name === 'Microsoft.VisualStudio.TestTools.UnitTesting' ? 'MSTest' : name)
  const namespaceAdvice = names.length ? 'Microsoft only ' + list(names) : 'no Microsoft namespaces'
  const relativeSupport = support.slice(config.dotnet.testAssembly.length + 1)
  const extra = `${supportCreate}(...).${requiredResultMember} and ${supportDelete}`
  const memberAdvice = tests.readers.length
    ? `${list(tests.readers)} (${relativeSupport} also ${extra})`
    : `${extra} in ${relativeSupport}`

  return bindTestReader({
    pinned, outsideNamespaces, namespaces: [...tests.namespaces], namespaceAdvice, memberAdvice,
    allowedUse(file, tokens, index, type) {
      const member = tokens[index + 2]?.value
      if (member === undefined || tokens[index + 1]?.value !== '.') return false
      const qualified = type + '.' + member
      if (allowed.has(qualified)) return true
      if (file !== support) return false
      if (qualified === supportDelete) return true
      if (qualified !== supportCreate || tokens[index + 3]?.value !== '(') return false
      const after = afterCall(tokens, index + 3)
      return tokens[after]?.value === '.' && tokens[after + 1]?.value === requiredResultMember
    },
  })
}
