import assert from 'node:assert/strict'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { candidate } from './test-support/csharp-candidate.ts'
import { csharpCases } from './test-support/csharp-cases.ts'

import type { DotnetViolation } from './dotnet-extract.ts'
import * as legacyDotnetTests from './fixtures/v7-legacy/dotnet-tests.ts'

const cases = csharpCases(import.meta.filename)
const test = cases.test
const temporary = cases.temporary
const checkDotnetTests = cases.entry(legacyDotnetTests.checkDotnetTests, candidate.checkDotnetTests)

const repo = path.resolve(import.meta.dirname, '../..')

const WHY = 'a test that can write files can write the flow log itself (G5, D50)'
const ALLOWED_USE = 'File.ReadAllText, File.Exists, Path.Combine and Path.GetTempPath (Support/TestLibrary.cs also Directory.CreateTempSubdirectory(...).FullName and Directory.Delete)'
const TEST_FILE = 'Library.Tests/Flows/ProbeTests.cs'
const SUPPORT_FILE = 'Library.Tests/Support/TestLibrary.cs'

/** The C# test rule over a tests directory holding exactly `files`. */
function checkTree(files: Readonly<Record<string, string>>): DotnetViolation[] {
  const dir = temporary('dotnet-tests-')
  try {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
      writeFileSync(path.join(dir, file), text)
    }
    return checkDotnetTests(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** A test class: `directive` is line 1, `member` line 8. */
function testClass(member: string, directive = 'using Microsoft.VisualStudio.TestTools.UnitTesting;'): string {
  return [directive, '', 'namespace Library.Tests.Flows;', '', '[TestClass]', 'public sealed class ProbeTests', '{', `    ${member}`, '}', ''].join('\n')
}

function notAllowed(file: string, line: number, what: string): DotnetViolation {
  return { rule: 'CS-test-reads-only', file, line, message: `a test may use only ${ALLOWED_USE}, not ${what}: ${WHY}` }
}

function refusedWord(line: number, name: string, kind: string): DotnetViolation {
  return { rule: 'CS-test-reads-only', file: TEST_FILE, line, message: `a test may not use ${name} (${kind}): ${WHY}` }
}

function outsideNamespace(line: number, name: string): DotnetViolation {
  return {
    rule: 'CS-test-reads-only',
    file: TEST_FILE,
    line,
    message: `a test may not use ${name} (System names only from the namespaces G2 allows; Microsoft only MSTest and Microsoft.Data.Sqlite): ${WHY}`,
  }
}

test('D50: a C# test that only reads files passes, and the test support may make and remove its private log directory', () => {
  assert.deepEqual(checkTree({
    [TEST_FILE]: testClass('public string Read(string dir) => File.Exists(Path.Combine(dir, "a.jsonl")) ? File.ReadAllText(Path.Combine(Path.GetTempPath(), "a")) : System.Globalization.CultureInfo.InvariantCulture.Name;'),
    [SUPPORT_FILE]: testClass('public static string Open() { string dir = Directory.CreateTempSubdirectory("flow-log-").FullName; Directory.Delete(dir, true); return dir; }'),
    'Library.Tests/SqliteProbe.cs': testClass('public object Open() => new SqliteConnection("Data Source=:memory:");', 'using Microsoft.Data.Sqlite;'),
    // A member named like a file type, after `.`, is the member, not the type.
    'Library.Tests/MemberProbe.cs': testClass('public object? Read(Probe probe) => probe.Path;'),
  }), [])
})

test('D50: a C# test may not write, create or delete files through File, Path or Directory', () => {
  for (const [member, what] of [
    ['public void Write() => File.WriteAllText("x", "y");', 'File.WriteAllText'],
    ['public void Append() => File.AppendAllText("x", "y");', 'File.AppendAllText'],
    ['public string Temp() => Path.GetTempFileName();', 'Path.GetTempFileName'],
    ['public void Make() => Directory.CreateDirectory("x");', 'Directory.CreateDirectory'],
    ['public string Temp() => Directory.CreateTempSubdirectory("x").FullName;', 'Directory.CreateTempSubdirectory'],
    ['public static string Name() => nameof(File);', 'File'],
  ]) {
    assert.deepEqual(checkTree({ [TEST_FILE]: testClass(member ?? '') }), [notAllowed(TEST_FILE, 8, what ?? '')], member)
  }
  // The support's temporary directory is a DirectoryInfo, which reaches FileInfo and its writers.
  for (const member of [
    'public static object Open() => Directory.CreateTempSubdirectory("x");',
    'public static object Open() => Directory.CreateTempSubdirectory("x").CreateSubdirectory("dotnet");',
  ]) {
    assert.deepEqual(checkTree({ [SUPPORT_FILE]: testClass(member) }), [notAllowed(SUPPORT_FILE, 8, 'Directory.CreateTempSubdirectory')], member)
  }
})

test('D50: a C# test may not name System.IO, another System or Microsoft namespace, a file type, a process, the environment, reflection or P/Invoke', () => {
  const member = 'public int Probe => 0;'
  for (const [directive, name] of [
    ['using System.IO;', 'System.IO'],
    ['using IO = System.IO;', 'System.IO'],
    ['using static System.IO.File;', 'System.IO.File'],
    ['using global::System.IO;', 'System.IO'],
    // Not System.IO, and still a file writer (XDocument.Save): System names are an allow-list.
    ['using System.Xml.Linq;', 'System.Xml.Linq'],
    ['using Microsoft.Win32;', 'Microsoft.Win32'],
  ]) {
    assert.deepEqual(checkTree({ [TEST_FILE]: testClass(member, directive ?? '') }), [outsideNamespace(1, name ?? '')], directive)
  }
  assert.deepEqual(checkTree({ [TEST_FILE]: testClass('public void Write() => System.IO.File.WriteAllText("x", "y");') }), [outsideNamespace(8, 'System.IO.File.WriteAllText')])
  assert.deepEqual(checkTree({ [TEST_FILE]: testClass('public void Write() => global::System.IO.File.WriteAllText("x", "y");') }), [outsideNamespace(8, 'System.IO.File.WriteAllText')])
  assert.deepEqual(checkTree({ [TEST_FILE]: testClass(member, 'using System.Reflection;') }), [outsideNamespace(1, 'System.Reflection'), refusedWord(1, 'Reflection', 'reflection')])
  for (const [code, name, kind] of [
    ['public object Open() => new FileStream("x", FileMode.Create);', 'FileStream', 'a file type'],
    ['public object Open(string x) => new StreamWriter(x);', 'StreamWriter', 'a file type'],
    ['public void Run() => Process.Start("sh");', 'Process', 'a process or the environment'],
    ['public string? Read() => Environment.GetEnvironmentVariable("X");', 'Environment', 'a process or the environment'],
    ['public object? Find() => typeof(LibraryMain).GetMethod("OpenFlowLog");', 'GetMethod', 'reflection'],
    ['public object? Find() => GetType().BaseType;', 'GetType', 'reflection'],
  ]) {
    assert.deepEqual(checkTree({ [TEST_FILE]: testClass(code ?? '') }).map((found) => found.message), [refusedWord(8, name ?? '', kind ?? '').message], code)
  }
  assert.deepEqual(checkTree({ [TEST_FILE]: testClass('[DllImport("libc")] private static extern int unlink(string name);') }), [
    refusedWord(8, 'DllImport', 'P/Invoke'),
    refusedWord(8, 'extern', 'P/Invoke'),
  ])
})

test('D50: the pinned MTP entry point (Program.cs) is the lead\'s, reviewed with its pin, and not read', () => {
  assert.deepEqual(checkTree({
    'Library.Tests/Program.cs': 'using System.Reflection;\n\ninternal static class Program\n{\n    private static object Entry() => Assembly.GetExecutingAssembly();\n}\n',
  }), [])
  assert.deepEqual(checkTree({
    'Library.Tests/Other.cs': 'using System.Reflection;\n',
  }).length, 2)
})

test('D50: the real C# tests only read files', () => {
  assert.deepEqual(checkDotnetTests(path.join(repo, 'apps/dotnet/tests')), [])
})

cases.verifyInventory()
