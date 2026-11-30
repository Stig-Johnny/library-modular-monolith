// The C# twin of G8 rule 5 (D50, J07-4): a C# test reaches no file writer, since it could write the flow log
// itself. Library/Main.cs writes the log (D50); a test may only read it. Over apps/dotnet/tests, every C#
// file but a pinned one (the MTP entry point, Program.cs, is the lead's, reviewed with its pin) may use:
// - File, Path and Directory only as File.ReadAllText, File.Exists, Path.Combine and Path.GetTempPath, and in
//   Support/TestLibrary.cs also Directory.CreateTempSubdirectory(...).FullName and Directory.Delete, for its
//   private log directory;
// - no other file type, no process or environment, no reflection and no P/Invoke, by name;
// - no System name outside the namespaces G2's built-in rule allows (so no System.IO name, using, alias or
//   using static) and no Microsoft name but MSTest's and Microsoft.Data.Sqlite's.
// It reads text only and runs nothing. A detector, not a proof (D37): review reads every test patch.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { PINNED_BUILD_FILES, REFLECTION, codeView, csTokens, lineAt, type CsToken } from './dotnet-build-files.ts'
import { FILE_TYPES, NATIVE_WORDS, filesUnder, outsideNamespaces, type DotnetViolation } from './dotnet-extract.ts'

/** What every finding ends with: why the rule exists. */
const WHY = 'a test that can write files can write the flow log itself (G5, D50)'

/** The members of File, Path and Directory a test may use, and the extra ones of the test support. */
const READERS: ReadonlyMap<string, readonly string[]> = new Map([
  ['File', ['ReadAllText', 'Exists']],
  ['Path', ['Combine', 'GetTempPath']],
  ['Directory', []],
])
const SUPPORT_FILE = 'Library.Tests/Support/TestLibrary.cs'
const SUPPORT_DIRECTORY = ['CreateTempSubdirectory', 'Delete']
const ALLOWED_USE = 'File.ReadAllText, File.Exists, Path.Combine and Path.GetTempPath (Support/TestLibrary.cs also Directory.CreateTempSubdirectory(...).FullName and Directory.Delete)'

/** The Microsoft namespaces a test may name: the test framework and the SQLite driver's own build check. */
const TEST_MICROSOFT = ['Microsoft.VisualStudio.TestTools.UnitTesting', 'Microsoft.Data.Sqlite']

/** Words a test may not use anywhere, even after `.`, each with what it reaches. */
const REFUSED_WORDS: ReadonlyMap<string, string> = new Map([
  ...[...FILE_TYPES.filter((type) => !READERS.has(type)), 'FileSystemInfo', 'RandomAccess'].map((word): [string, string] => [word, 'a file type']),
  ...['Process', 'ProcessStartInfo', 'Environment'].map((word): [string, string] => [word, 'a process or the environment']),
  // The build-file gate's reflection list, and the names a test reaches a private member or another type by.
  ...[...REFLECTION, 'Reflection', 'Assembly', 'AppDomain', 'AppContext', 'GetType', 'MethodInfo', 'PropertyInfo', 'FieldInfo',
    'MemberInfo', 'ConstructorInfo', 'MakeGenericMethod', 'MakeGenericType', 'CreateDelegate'].map((word): [string, string] => [word, 'reflection']),
  ...[...NATIVE_WORDS].map((word): [string, string] => [word, 'P/Invoke']),
])

/** The pinned C# files under apps/dotnet/tests, relative to it. */
const PINNED_TESTS: ReadonlySet<string> = new Set(Object.keys(PINNED_BUILD_FILES)
  .filter((file) => file.startsWith('tests/') && file.endsWith('.cs'))
  .map((file) => file.slice('tests/'.length)))

/** The index after the bracket that closes the `(` at `open`; tokens.length when it is never closed. */
function afterCall(tokens: readonly CsToken[], open: number): number {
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

/** Is the use of File, Path or Directory at `index` one this file may make? */
function allowedUse(file: string, tokens: readonly CsToken[], index: number, type: string): boolean {
  const member = tokens[index + 2]
  if (tokens[index + 1]?.value !== '.' || member === undefined) return false
  if (READERS.get(type)?.includes(member.value) === true) return true
  if (file !== SUPPORT_FILE || type !== 'Directory' || !SUPPORT_DIRECTORY.includes(member.value)) return false
  if (member.value === 'Delete') return true
  // The temporary directory's DirectoryInfo reaches FileInfo and its writers: the support takes its path only.
  const after = tokens[index + 3]?.value === '(' ? afterCall(tokens, index + 3) : -1
  return tokens[after]?.value === '.' && tokens[after + 1]?.value === 'FullName'
}

/** The findings of one test file, `file` relative to apps/dotnet/tests. */
function testFileViolations(file: string, text: string): DotnetViolation[] {
  const at = (offset: number, message: string): DotnetViolation =>
    ({ rule: 'CS-test-reads-only', file, line: lineAt(text, offset), message: `${message}: ${WHY}` })
  const tokens = csTokens(codeView(text).replace(/@(?=[A-Za-z_])/g, ' '))
  const violations = outsideNamespaces(file, text, TEST_MICROSOFT).map(({ offset, name }) =>
    at(offset, `a test may not use ${name} (System names only from the namespaces G2 allows; Microsoft only MSTest and Microsoft.Data.Sqlite)`))
  tokens.forEach((token, index) => {
    if (!token.word) return
    const refused = REFUSED_WORDS.get(token.value)
    const previous = tokens[index - 1]?.value
    if (refused !== undefined) {
      violations.push(at(token.offset, `a test may not use ${token.value} (${refused})`))
    } else if (READERS.has(token.value) && previous !== '.' && previous !== '?.' && !allowedUse(file, tokens, index, token.value)) {
      const member = tokens[index + 1]?.value === '.' ? `.${tokens[index + 2]?.value ?? ''}` : ''
      violations.push(at(token.offset, `a test may use only ${ALLOWED_USE}, not ${token.value}${member}`))
    }
  })
  return violations.sort((left, right) => left.line - right.line)
}

/** The C# test rule over `testsDir` (apps/dotnet/tests); each finding's file is relative to it. */
export function checkDotnetTests(testsDir: string): DotnetViolation[] {
  if (!existsSync(testsDir)) return []
  return filesUnder(testsDir, '.cs')
    .filter((file) => !PINNED_TESTS.has(file))
    .flatMap((file) => testFileViolations(file, readFileSync(path.join(testsDir, file), 'utf8')))
}
