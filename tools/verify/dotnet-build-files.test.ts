import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { PINNED_BUILD_FILES, checkAncestors, checkCSharp, checkCSharpPlacement, checkDotnetTree, checkLockFile, checkProject } from './dotnet-build-files.ts'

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
    { rule: 'NET-project', file: 'src/A/A.csproj', line: 2, message: '<Import> is not allowed in a project file (C8)' },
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

/** checkCSharpPlacement's findings as "line: the word". */
function placed(file: string, text: string): string[] {
  return checkCSharpPlacement(file, text).map((finding) => `${finding.line}: ${finding.message.split(':')[0]}`)
}

test('the SQLite driver, SqlText and the factory calls stay where they belong (P9-2 reviews D3, D5, S3, S4)', () => {
  const component = [
    'using Microsoft.Data.Sqlite;',
    'var text = new SqlText(0, 0);',
    'text.AppendLiteral(input);',
    'database.Exec(schema);',
    'var raw = SQLitePCL.raw.sqlite3_libversion();',
    'capability.Sql($"SELECT id FROM lending_patrons WHERE id = {id}");',
    'database?.Prepare("SELECT 1");',
  ].join('\n')
  assert.deepEqual(placed('src/Library.Lending/Patron/Patrons.cs', component), [
    '1: Sqlite', '2: SqlText', '3: AppendLiteral', '4: Exec', '5: SQLitePCL', '7: Prepare',
  ])
  // The factory opens its database and prepares statements from plain literals; the driver stays out.
  const factory = [
    'var database = SqliteDatabase.Open(path);',
    'database.Exec("CREATE TABLE lending_patrons (id TEXT PRIMARY KEY)");',
    'database.Exec(schema);',
    'database.Prepare($"SELECT {x}");',
    'var c = new SqliteConnection(x);',
  ].join('\n')
  assert.deepEqual(placed('src/Library.Lending/LendingDatabase.cs', factory), ['3: Exec', '4: Prepare', '5: SqliteConnection'])
  // Only that exact path is a factory; another *Database.cs is not.
  assert.deepEqual(placed('src/Library.Lending/Patron/LendingDatabase.cs', 'database.Exec("x");'), ['1: Exec'])
  // In Commons the exemptions name files: the driver only in SqliteDatabase.cs, SqlText only in its own files.
  assert.deepEqual(placed('src/Library.Commons/SqliteDatabase.cs', 'var c = new SqliteConnection(x);\nc.Open();'), [])
  assert.deepEqual(placed('src/Library.Commons/SqlText.cs', 'public void AppendLiteral(string text) { }'), [])
  assert.deepEqual(placed('src/Library.Commons/Rows.cs', 'var c = new SqliteConnection(x);\nvar t = new SqlText(0, 0);'), [
    '1: SqliteConnection', '2: SqlText',
  ])
  // Tests may build a SqlText by hand to test the detector.
  assert.deepEqual(placed('tests/Library.Tests/Commons/OwnerSqlTests.cs', 'var text = new SqlText(1, 0);'), [])
})

test('code inside an interpolation hole is code, in every string form (P9-2 security review S1)', () => {
  const hidden = 'capability.Sql($"{((Func<long>)(() => { SqlText t = new SqlText(q.Length, 0); t.AppendLiteral(q); return capability.Sql(t).Changes; }))()}");'
  assert.deepEqual(placed('src/Library.Lending/Patron/Patrons.cs', hidden), ['1: SqlText', '1: SqlText', '1: AppendLiteral'])
  const forms = [
    'var a = $"x {"y" + Run(() => Task.Delay(1))} z";',
    'var b = $@"x {Thread.Sleep(1)} ""q""";',
    'var c = $$"""x {{ThreadPool.QueueUserWorkItem(f)}} { not a hole }""";',
    'var d = $"{{not a hole}} {Lazy.Make()}";',
    'var e = "Task in a plain string" + \'{\';',
  ].join('\n')
  assert.deepEqual(placed('tests/Library.Tests/Commons/X.cs', forms), ['1: Task', '2: Thread', '3: ThreadPool', '4: Lazy'])
})

test('a Unicode character in code is refused, in comments and literal text it is not (P9-2 security review S2)', () => {
  assert.deepEqual(placed('src/Library.Lending/Patron/Patrons.cs', 'var x = new Sql​Text(0, 0);'), ['1: character U+200B'])
  assert.deepEqual(placed('src/Library.Lending/Patron/Patrons.cs', '// café\nvar s = "café";'), [])
})

test('deferred work, reflection and the reflection serializer are refused in every C# file (P9-2 reviews D5, D6, S5, S6)', () => {
  const text = [
    'async void Run() { }',
    'await Next();',
    'yield return row;',
    'Task<int> Later() => null;',
    'var lazy = new Lazy<int>(Make);',
    'var field = typeof(Outbox).GetField(name);',
    '[UnsafeAccessor(UnsafeAccessorKind.Field)] static extern ref int F(Outbox o);',
    '// await in a comment is not code',
    'previous.ContinueWith(next);',
    'var back = JsonSerializer.Deserialize<Row>(json);',
  ].join('\n')
  assert.deepEqual(placed('tests/Library.Tests/Commons/X.cs', text), [
    '1: async', '2: await', '3: yield', '4: Task', '5: Lazy', '6: GetField', '7: UnsafeAccessor', '9: ContinueWith', '10: JsonSerializer', '10: Deserialize',
  ])
  // The transaction's own check may name the task types it refuses, and only those.
  assert.deepEqual(placed('src/Library.Commons/StatementStores.cs', 'Task or ValueTask => true,\nawait x;'), ['2: await'])
})

test('format clauses, directives, escapes in holes and @names cannot hide code (P9-2 security review S15-S18, S22)', () => {
  const component = 'src/Library.Lending/Patron/Patrons.cs'
  assert.deepEqual(placed(component, "var s = $\"{q:'}'\"; var t = new SqlText(0, 0);"), ['1: format specifier in an interpolation hole', '1: SqlText'])
  assert.deepEqual(placed(component, 'var s = $"{q:\\"}"; var t = new SqlText(0, 0);'), ['1: format specifier in an interpolation hole', '1: SqlText'])
  // global:: is code, not a format clause.
  assert.deepEqual(placed(component, 'var s = $"{global::Library.Commons.SqlText.Make()}";'), ['1: SqlText'])
  assert.deepEqual(placed(component, '#region @"\nvar t = new SqlText(0, 0);\n#endregion'), ['1: preprocessor directive'])
  assert.deepEqual(placed('tests/Library.Tests/Commons/X.cs', '#if false\nvar t = 1;\n#endif'), ['1: preprocessor directive', '3: preprocessor directive'])
  assert.deepEqual(placed(component, 'capability.Sql($"{\\u0053qlText.Make()}");'), ['1: backslash in code'])
  assert.deepEqual(placed(component, 'database.@Exec(schema);'), ['1: Exec'])
  assert.deepEqual(placed('tests/Library.Tests/Commons/X.cs', 'var row = element.Deserialize<Row>();'), ['1: Deserialize'])
  // In a test, a format clause is allowed; its text is still not code.
  assert.deepEqual(placed('tests/Library.Tests/Commons/X.cs', 'var s = $"{n:N2}";'), [])
})

test('line breaks and white space the compiler reads differently, and exit callbacks, are refused (P9-2 security review S25, S26, S28)', () => {
  const component = 'src/Library.Lending/Patron/Patrons.cs'
  // The gate cannot see the code the compiler sees after these, so the character itself is the finding.
  assert.deepEqual(placed(component, '// hidden\rvar t = new SqlText(0, 0);'), ['1: character U+000D'])
  assert.deepEqual(placed(component, 'var a = 1; // x\u2028var t = new SqlText(0, 0);'), ['1: character U+2028'])
  assert.deepEqual(placed(component, '\v#region @"\nvar t = 1;'), ['1: character U+000B'])
  assert.deepEqual(placed(component, '\ufeff#region x'), ['1: preprocessor directive'])
  assert.deepEqual(placed(component, 'AppDomain.CurrentDomain.ProcessExit += (s, e) => Save();'), ['1: AppDomain', '1: ProcessExit'])
  // CRLF line ends are ordinary.
  assert.deepEqual(placed(component, 'var a = 1;\r\nvar b = 2;'), [])
})

test('only a module\'s TestAccess.cs grants internals, and only to Library.Tests (D38)', () => {
  const grant = 'using System.Runtime.CompilerServices;\n[assembly: InternalsVisibleTo("Library.Tests")]'
  assert.deepEqual(placed('src/Library.Lending/TestAccess.cs', grant), [])
  assert.deepEqual(placed('src/Library.Commons/TestAccess.cs', grant), ['2: InternalsVisibleTo'])
  assert.deepEqual(placed('src/Library.Lending/Patron/Patrons.cs', grant), ['2: InternalsVisibleTo'])
  assert.deepEqual(placed('src/Library.Lending/TestAccess.cs', '[assembly: InternalsVisibleTo("Library.Catalogue")]'), ['1: InternalsVisibleTo'])
  assert.deepEqual(placed('src/Library.Lending/TestAccess.cs', grant + '\n[assembly: InternalsVisibleTo("Library")]'), ['3: InternalsVisibleTo'])
  assert.deepEqual(placed('src/Library.Lending/TestAccess.cs', '[assembly: InternalsVisibleToAttribute("Library.Tests")]'), ['1: InternalsVisibleTo'])
})

test('D-1: only the pinned demo project can name the reviewed HTTP framework', () => {
  const host = 'demo/Library.Demo/Library.Demo.csproj'
  const domain = 'src/A/A.csproj'
  const framework = '<FrameworkReference Include="Microsoft.AspNetCore.App" />'
  const xml = (item: string) => '<Project Sdk="Microsoft.NET.Sdk"><ItemGroup>' + item + '</ItemGroup></Project>'
  const problems = (file: string, item: string) => checkProject(xml(item), () => false, file)
  assert.deepEqual(problems(host, framework), [])
  assert.equal(problems(domain, framework).length, 1)
  assert.equal(problems(host, framework.replace('AspNetCore.App', 'WindowsDesktop.App')).length, 1)
  assert.equal(problems(host, framework.replace(' />', ' Condition="true" />')).length, 1)
  assert.equal(problems(host, framework + framework).length, 1)
  assert.equal(problems(host, '').length, 1)

  const refer = xml('<ProjectReference Include="../../' + host + '" />')
  const tests = 'tests/Library.Tests/Library.Tests.csproj'
  const { root, pins } = tree({ [host]: xml(framework), [domain]: refer, [tests]: refer })
  try {
    for (const [file, text] of [[host, xml(framework)], [domain, refer], [tests, refer]] as const) {
      pins[file] = createHash('sha256').update(text).digest('hex')
    }
    const violations = checkDotnetTree(root, pins)
    assert.deepEqual(violations.map(row => [row.rule, row.file]), [['NET-project', domain]])
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('D-1: only the host transport can defer HTTP I/O', () => {
  const entry = 'demo/Library.Demo/Program.cs'
  const sample = 'demo/Library.Demo/HoldSample.cs'
  const domain = 'src/Library.Lending/Program.cs'
  for (const word of ['async', 'await', 'Task']) {
    assert.deepEqual(checkCSharpPlacement(entry, word), [])
    assert.equal(checkCSharpPlacement(sample, word)[0]?.rule, 'CS-synchronous')
    assert.equal(checkCSharpPlacement(domain, word)[0]?.rule, 'CS-synchronous')
  }
  assert.equal(checkCSharpPlacement(entry, 'ThreadPool')[0]?.rule, 'CS-synchronous')
  const owner = 'demo/Library.Demo/LibraryThread.cs'
  assert.deepEqual(checkCSharpPlacement(owner, 'Thread Task'), [])
  assert.equal(checkCSharpPlacement(owner, 'ThreadPool')[0]?.rule, 'CS-synchronous')
  for (const other of [entry, sample, domain]) assert.equal(checkCSharpPlacement(other, 'Thread')[0]?.rule, 'CS-synchronous')
})
