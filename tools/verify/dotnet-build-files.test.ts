import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { PINNED_BUILD_FILES, checkAncestors, checkCSharp, checkDotnetTree, checkLockFile, checkProject } from './dotnet-build-files.ts'

const repo = path.resolve(import.meta.dirname, '../..')

const PROJECT = '<Project Sdk="Microsoft.NET.Sdk">\n  <PropertyGroup>\n    <OutputType>Exe</OutputType>\n  </PropertyGroup>\n</Project>\n'
const BASE: Record<string, string> = {
  '.editorconfig': 'root = true\n',
  '.gitignore': 'bin/\n',
  'src/A/A.csproj': PROJECT,
  'src/A/Thing.cs': 'namespace A;\npublic sealed class Thing { }\n',
}

/** A tree with BASE (plus `extra`) and pins for BASE's build files. */
function tree(extra: Record<string, string> = {}): { root: string; pins: Record<string, string> } {
  const root = mkdtempSync(path.join(tmpdir(), 'dotnet-gate-'))
  for (const [file, text] of Object.entries({ ...BASE, ...extra })) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text)
  }
  const pins: Record<string, string> = {}
  for (const file of ['.editorconfig', '.gitignore', 'src/A/A.csproj']) {
    pins[file] = createHash('sha256').update(BASE[file] ?? '').digest('hex')
  }
  return { root, pins }
}

function messages(root: string, pins: Record<string, string>): string[] {
  return checkDotnetTree(root, pins).map((violation) => `${violation.file}: ${violation.message}`)
}

test('the repository tree matches its pinned build files and passes every rule', () => {
  assert.deepEqual(checkDotnetTree(path.join(repo, 'apps/dotnet'), PINNED_BUILD_FILES), [])
})

test('a tree of pinned build files, C# and Markdown passes', () => {
  const { root, pins } = tree({ 'README.md': '# A\n' })
  assert.deepEqual(messages(root, pins), [])
})

test('a changed or missing pinned build file is refused', () => {
  const changed = tree({ '.editorconfig': 'root = true\n[*.cs]\ndotnet_diagnostic.CS0168.severity = none\n' })
  assert.deepEqual(messages(changed.root, changed.pins), [
    '.editorconfig: a protected build file (ADR 0005) differs from its pinned SHA-256: only the lead changes it, with tools/verify/dotnet-build-files.ts and the VM pins',
  ])
  const missing = tree()
  assert.deepEqual(messages(missing.root, { ...missing.pins, 'global.json': '0'.repeat(64) }), [
    'global.json: a pinned build file is missing',
  ])
})

test('a file MSBuild would import, an unpinned project or a config file is refused', () => {
  for (const file of ['src/A/A.csproj.user', 'src/A/B.csproj', 'Directory.Packages.props', 'src/A/x.rsp', 'tests/testconfig.json']) {
    const { root, pins } = tree({ [file]: '<Project />\n' })
    assert.deepEqual(messages(root, pins), [
      `${file}: only the pinned build files, C# sources (.cs) and Markdown (.md) may be in apps/dotnet; a new project or build file is the lead's, with its pin`,
    ], file)
  }
})

test('a dotfile other than the two pinned ones is refused (D31)', () => {
  const { root, pins } = tree({ '.globalconfig': 'is_global = true\n' })
  assert.deepEqual(messages(root, pins), [
    '.globalconfig: the only dotfiles in apps/dotnet are the pinned .editorconfig and .gitignore (D31)',
  ])
})

test('a name with a newline, a space or a leading dash is refused (R35, R36)', () => {
  for (const name of ['x.md\n-nowarn:CS0168\n#.cs', 'a b.cs', '-x.cs', 'x.cs\n']) {
    const { root, pins } = tree({ [`src/A/${name}`]: 'namespace A;\n' })
    assert.deepEqual(messages(root, pins), [
      `src/A/${name}: name not allowed: only A-Z a-z 0-9 _ . - (the VM refuses others, review R35)`,
    ], JSON.stringify(name))
  }
})

test('a symbolic link and a build-output directory are refused', () => {
  const linked = tree()
  symlinkSync('/etc/hostname', path.join(linked.root, 'src/A/Link.cs'))
  assert.deepEqual(messages(linked.root, linked.pins), ['src/A/Link.cs: not a regular file or directory'])
  const output = tree({ 'src/A/obj/x.md': '' })
  assert.deepEqual(messages(output.root, output.pins), [
    'src/A/obj: this directory is not allowed in apps/dotnet (build output or tool settings)',
  ])
})

test('a pinned project outside the allow-list is still refused, with its line', () => {
  const project = '<Project Sdk="Microsoft.NET.Sdk">\n  <Import Project="x.targets" />\n</Project>\n'
  const { root, pins } = tree({ 'src/A/A.csproj': project })
  const repinned = { ...pins, 'src/A/A.csproj': createHash('sha256').update(project).digest('hex') }
  assert.deepEqual(checkDotnetTree(root, repinned), [
    { file: 'src/A/A.csproj', line: 2, message: '<Import> is not allowed in a project file (C8)' },
  ])
})

test('the project allow-list refuses imports, targets, conditions, expansions and unreviewed packages', () => {
  const refuse = (body: string): string[] =>
    checkProject(`<Project Sdk="Microsoft.NET.Sdk">\n${body}\n</Project>\n`, (include) => include === '../B/B.csproj')
      .map((finding) => finding.message)
  assert.deepEqual(refuse('<Target Name="X"><Exec Command="id" /></Target>'), [
    '<Target> is not allowed in a project file (C8)',
    '<Exec> is not allowed in a project file (C8)',
  ])
  assert.deepEqual(refuse('<PropertyGroup Condition="true"><Nullable>enable</Nullable></PropertyGroup>'), [
    '<PropertyGroup> only directly in <Project>, with no attributes (no Condition)',
  ])
  assert.deepEqual(refuse('<PropertyGroup><RestoreSources>http://x</RestoreSources></PropertyGroup>'), [
    'property <RestoreSources> is not on the allow-list (C8)',
  ])
  assert.deepEqual(refuse('<PropertyGroup><AssemblyName>$([System.IO.File]::ReadAllText(x))</AssemblyName></PropertyGroup>'), [
    'no property functions or $(...), @(...), %(...) expansions in a project file (C8)',
  ])
  assert.deepEqual(refuse('<ItemGroup><PackageReference Include="Microsoft.Data.Sqlite" Version="10.0.14" /></ItemGroup>'), [
    'package Microsoft.Data.Sqlite@10.0.14 is not a reviewed package at its reviewed version',
  ])
  assert.deepEqual(refuse('<ItemGroup><ProjectReference Include="../../../x/X.csproj" /></ItemGroup>'), [
    'a ProjectReference names a pinned .csproj inside apps/dotnet',
  ])
  assert.deepEqual(refuse('<ItemGroup><ProjectReference Include="../B/B.csproj" /></ItemGroup>'), [])
  assert.deepEqual(checkProject('<Project Sdk="Microsoft.NET.Sdk.Web" />\n', () => true).map((finding) => finding.message), [
    'a project is <Project Sdk="Microsoft.NET.Sdk"> with no other attribute',
  ])
})

/** checkCSharp's findings as "line: first words of the message". */
function cs(text: string): string[] {
  return checkCSharp(text).map((finding) => `${finding.line}: ${finding.message.split(':')[0]}`)
}

test('collection expressions are found wherever an expression starts (D30)', () => {
  const lines = [
    'int[] a = [1, 2];',
    'List<int> b = [];',
    'M([1, 2]);',
    'int[] F() { return []; }',
    'Func<int, int[]> g = x => [x];',
    'foreach (var v in [1, 2]) { }',
    'var c = flag ? [] : a;',
    'N(items: [3]);',
  ]
  assert.deepEqual(cs(lines.join('\n')), lines.map((_, index) => `${index + 1}: a collection expression`))
})

test('attributes, element access, array types, patterns and initializers are not collection expressions', () => {
  const text = [
    '[assembly: Parallelize]',
    '[TestClass]',
    'public sealed class T {',
    '  [TestMethod] public void M([NotNull] string s, [A][B] int n) { }',
    '  int X(int[] a, int[]? b) => a[0] + (b?[0] ?? 0) + new[] { 1 }[0] + new int[3].Length;',
    '  int Y(int[] a) => a switch { [] => 0, [_, ..] => 1 };',
    '  bool Z(int[] a) => a is [1, 2];',
    '  Dictionary<string, int> D() => new Dictionary<string, int> { ["a"] = 1, ["b"] = 2 };',
    '  string S() => "= [1]" + @"a "" = [2]" + """ = [3] """ + $"{1}" + \'[\'; // = [4]',
    '  /* return [5]; */',
    '}',
  ].join('\n')
  assert.deepEqual(cs(text), [])
})

test('the strict-mode helpers, unsafe code, inline arrays and params spans are named', () => {
  const text = [
    'var bytes = MemoryMarshal.AsBytes(span);',
    'ref int r = ref Unsafe.As<long, int>(ref l);',
    'var s = CollectionsMarshal.AsSpan(list);',
    '[InlineArray(4)] struct Buffer { int e; }',
    'void P(params ReadOnlySpan<int> xs) { }',
    'unsafe { }',
  ].join('\n')
  assert.deepEqual(cs(text), [
    '1: MemoryMarshal',
    '2: Unsafe',
    '3: CollectionsMarshal',
    '4: [InlineArray] types are lowered with Unsafe',
    '5: a params span parameter',
    '6: unsafe code is refused',
  ])
})

test('calls that bind to params span overloads are found only in their expanded form', () => {
  const text = [
    'string.Join(", ", a, b);',
    'string.Join(", ", items);',
    'Task.WhenAll(first, second);',
    'Task.WhenAll(tasks);',
    'Path.Combine(a, b, c, d);',
    'System.IO.Path.Combine(a, b, c, d, e);',
    'String.Concat(F(1, 2), "x");',
  ].join('\n')
  assert.deepEqual(cs(text), ['1: string.Join with 3 or more arguments binds to its params ReadOnlySpan overload, and the VM\'s strict assembly scan refuses MemoryMarshal, Unsafe and CollectionsMarshal (D30); pass one array', '3: Task.WhenAll with 2 or more arguments binds to its params ReadOnlySpan overload, and the VM\'s strict assembly scan refuses MemoryMarshal, Unsafe and CollectionsMarshal (D30); pass one array', '6: Path.Combine with 5 or more arguments binds to its params ReadOnlySpan overload, and the VM\'s strict assembly scan refuses MemoryMarshal, Unsafe and CollectionsMarshal (D30); pass one array, or combine in two steps'])
})

test('a finding after a multi-line raw string keeps its line, and extension loading is banned even in a comment', () => {
  const text = 'var sql = """\n  select [1]\n  """;\nint[] a = [];\n// connection.LoadExtension("x");\n'
  assert.deepEqual(cs(text), [
    '4: a collection expression',
    '5: SQLite extension loading is banned (nuget-mstest-sqlite-review.md 6.2.5)',
  ])
})

test('no .NET build file sits above apps/dotnet in the repository, and one there is refused (review F1)', () => {
  assert.deepEqual(checkAncestors(repo), [])
  const root = mkdtempSync(path.join(tmpdir(), 'dotnet-gate-'))
  mkdirSync(path.join(root, 'apps'))
  writeFileSync(path.join(root, 'Directory.Packages.props'), '<Project />\n')
  writeFileSync(path.join(root, 'apps/Global.json'), '{}\n')
  writeFileSync(path.join(root, 'apps/x.globalconfig'), '')
  writeFileSync(path.join(root, 'README.md'), '')
  assert.deepEqual(checkAncestors(root).map((violation) => violation.file).sort(), ['Directory.Packages.props', 'apps/Global.json', 'apps/x.globalconfig'])
})

test('a lock file may list only the reviewed packages, at their versions, with their content hashes (review F2)', () => {
  const lock = (entries: Record<string, unknown>): string => JSON.stringify({ version: 1, dependencies: { 'net10.0': entries } })
  const core = { type: 'Transitive', resolved: '2.1.14', contentHash: 'LqyPmc38sTnZGivatrJ918DhnohR4SUg+I+9ps+nYrh3VC1sRakjpbJfiRLHRstRT7O9l+BOP/zser8vw+qPPw==' }
  assert.deepEqual(checkLockFile(lock({ 'SQLitePCLRaw.core': core, library: { type: 'Project' } })), [])
  assert.deepEqual(checkLockFile(lock({ 'SQLitePCLRaw.core': { ...core, resolved: '2.1.13' } })), [
    'SQLitePCLRaw.core@2.1.13 is not a reviewed package at its reviewed version',
  ])
  assert.deepEqual(checkLockFile(lock({ 'SQLitePCLRaw.core': { ...core, contentHash: 'AAAA' } })), [
    "SQLitePCLRaw.core@2.1.14 has a contentHash other than the reviewed package's",
  ])
  assert.deepEqual(checkLockFile(JSON.stringify({ version: 1, dependencies: { 'net10.0': {}, 'net9.0': {} } })), [
    'a lock file is version 1 with only net10.0',
  ])
  assert.deepEqual(checkLockFile('{'), ['not valid JSON'])
})

test('a string right after a keyword, a verbatim string of quotes and an escaped name hide nothing (review F3, F4)', () => {
  assert.deepEqual(cs('string F() { return"/*"; }\nint[] a = [];\n'), ['2: a collection expression'])
  assert.deepEqual(cs('var q = @"""""";\nint[] a = [];\n'), ['2: a collection expression'])
  assert.deepEqual(cs('var s = M\\u0065moryMarshal.AsBytes(x);\n'), ['1: a Unicode escape outside a string or character literal is not allowed'])
})
