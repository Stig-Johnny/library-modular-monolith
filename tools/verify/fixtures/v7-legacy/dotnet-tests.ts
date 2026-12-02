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
import { PINNED_BUILD_FILES, type CsToken } from './dotnet-build-files.ts'
import { outsideNamespaces } from './dotnet-extract.ts'
import { afterCall, bindTestReader } from '../../engine/dotnet-test-files.ts'
export { configuredDotnetTests } from '../../engine/dotnet-test-files.ts'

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

/** The pinned C# files under apps/dotnet/tests, relative to it. */
const PINNED_TESTS: ReadonlySet<string> = new Set(Object.keys(PINNED_BUILD_FILES)
  .filter((file) => file.startsWith('tests/') && file.endsWith('.cs'))
  .map((file) => file.slice('tests/'.length)))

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

export const checkDotnetTests = bindTestReader({
  pinned: PINNED_TESTS, namespaces: TEST_MICROSOFT, outsideNamespaces,
  namespaceAdvice: 'Microsoft only MSTest and Microsoft.Data.Sqlite', memberAdvice: ALLOWED_USE, allowedUse,
})
