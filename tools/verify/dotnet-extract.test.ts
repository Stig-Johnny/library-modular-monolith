import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { dotnetSummaryLines, extractDotnet, plainString, type DotnetResult } from './dotnet-extract.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const contractsDir = path.join(repo, 'docs/architecture')

function lines(...rows: string[]): string {
  return `${rows.join('\n')}\n`
}

/** Lending's manifest with one publishes entry of the caller's (line 10). */
function lendingModule(publishes: string): string {
  return lines(
    'using Library.Lending.Book;',
    '',
    'namespace Library.Lending;',
    '',
    'public static class LendingModule',
    '{',
    '    private static readonly Manifest LendingManifest = new Manifest(',
    '        new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal)',
    '        {',
    `            ${publishes}`,
    '        },',
    '        new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal)',
    '        {',
    '            ["patron"] = new string[] { "BookDuplicateHoldFound" },',
    '            ["dailysheet"] = Array.Empty<string>(),',
    '        });',
    '}',
  )
}

/** Lending's factory: `extra` is line 11, `owned` the owner list of line 14. */
function lendingDatabase(extra: string, owned: string): string {
  return lines(
    'using Library.Commons;',
    '',
    'namespace Library.Lending;',
    '',
    'public sealed class LendingDatabase',
    '{',
    '    internal static OwnerSql OpenLending(SqliteDatabase database)',
    '    {',
    '        database.Exec("CREATE TABLE IF NOT EXISTS books (book_id TEXT PRIMARY KEY)");',
    '        database.Exec("CREATE TABLE IF NOT EXISTS lending_outbox (seq INTEGER PRIMARY KEY)");',
    `        ${extra}`,
    '        return database.CreateOwnerSql(',
    '            "book",',
    `            new string[] { ${owned} },`,
    '            Tables.All);',
    '    }',
    '}',
  )
}

// The data contract's twelve tables, in its order.
const DATA_TABLES = [
  'catalogue_book', 'catalogue_book_instance', 'catalogue_outbox', 'patrons', 'patron_holds',
  'patron_overdue_checkouts', 'books', 'dailysheet_holds', 'dailysheet_checkouts', 'lending_outbox',
  'lending_receipts', 'lending_dead_letters',
]

/** Commons' Tables.cs with the given list (each table on its own line, from line 7). */
function tableList(tables: readonly string[]): string {
  return lines(
    'namespace Library.Commons;',
    '',
    'public static class Tables',
    '{',
    '    public static IReadOnlyList<string> All { get; } = new[]',
    '    {',
    ...tables.map((table) => `        "${table}",`),
    '    };',
    '}',
  )
}

// The extractor reads names and does not compile: Manifest needs no `using Library.Commons;` in
// LendingModule.cs here, which keeps the root's edges to the designed one.
const GOOD: Readonly<Record<string, string>> = {
  'Library/Main.cs': lines(
    'using System.Globalization;',
    'using Library.Catalogue;',
    'using Library.Commons;',
    'using Library.Lending;',
    '',
    'namespace Library;',
    '',
    'public static class LibraryMain',
    '{',
    '}',
  ),
  'Library.Commons/Ports.cs': lines(
    'namespace Library.Commons;',
    '',
    'public sealed class Clock',
    '{',
    '}',
    '',
    'public sealed record Manifest(object Publishes, object Handles);',
  ),
  'Library.Commons/Tables.cs': tableList(DATA_TABLES),
  'Library.Catalogue/Domain/Book.cs': lines(
    'using Library.Commons;',
    '',
    'namespace Library.Catalogue;',
    '',
    'public sealed record BookId(string Value);',
  ),
  'Library.Lending/Patron/Domain/PatronId.cs': lines(
    'using Library.Catalogue;',
    'using Library.Commons;',
    '',
    'namespace Library.Lending.Patron;',
    '',
    'public sealed record PatronId(string Value);',
  ),
  'Library.Lending/Book/Domain/LendingBook.cs': lines(
    'using Library.Lending.Patron;',
    '',
    'namespace Library.Lending.Book;',
    '',
    'public sealed record LendingBook(PatronId By);',
  ),
  'Library.Lending/LendingModule.cs': lendingModule('["book"] = new string[] { "BookDuplicateHoldFound" },'),
  'Library.Lending/LendingDatabase.cs': lendingDatabase('', '"books"'),
  // D38: assembly attributes and no namespace, as the real TestAccess.cs.
  'Library.Lending/TestAccess.cs': lines(
    'using System.Runtime.CompilerServices;',
    '',
    '[assembly: InternalsVisibleTo("Library.Tests")]',
  ),
}

function extractTree(files: Readonly<Record<string, string>>): DotnetResult {
  const dir = mkdtempSync(path.join(tmpdir(), 'dotnet-extract-'))
  try {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
      writeFileSync(path.join(dir, file), text)
    }
    return extractDotnet(dir, contractsDir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('P9-6: a C# tree that follows the contracts has the edges its names spell and no violation', () => {
  const result = extractTree(GOOD)
  assert.deepEqual(result.violations, [])
  assert.deepEqual(result.modules.built, [
    'catalogue --> commons',
    'lending --> catalogue',
    'lending --> commons',
    'main --> catalogue',
    'main --> commons',
    'main --> lending',
  ])
  assert.deepEqual(result.components.built, [
    'book --> patron',
    'patron --> catalogue',
    'patron --> commons',
    'root --> book',
  ])
  assert.deepEqual(result.events.built, ['BookDuplicateHoldFound --> patron', 'book --> BookDuplicateHoldFound'])
  assert.deepEqual(result.data.built, ['book --> books', 'lending --> lending_outbox'])
  assert.deepEqual(dotnetSummaryLines(result), [
    'design vs code: dotnet modules 6/6 edges built',
    'design vs code: dotnet lending-components 4/16 edges built',
    'design vs code: dotnet events 2/26 edges built',
    'design vs code: dotnet data 2/12 edges built',
  ])
})

test('V-10: the lending module wires the patron publisher, never the book publisher', () => {
  const file = 'Library.Lending/LendingModule.cs'
  const manifest = GOOD[file]
  assert.ok(manifest)
  function check(expression: string) {
    const source = manifest + lines('partial class Wiring {', '    object Make() => ' + expression + ';', '}')
    return extractTree({ ...GOOD, [file]: source }).violations.filter(row => row.rule === 'CS-publisher-owner')
  }
  assert.deepEqual(check('bus.PublisherFor("lending", "patron")'), [])
  assert.deepEqual(check('bus.PublisherFor("lending", "book")'), [{
    file, rule: 'CS-publisher-owner', line: manifest.split('\n').length + 1,
    message: 'requested publisher lending/book; this file may request lending/patron',
  }])
  for (const expression of ['bus.PublisherFor', 'bus.PublisherFor(module, "patron")']) {
    assert.match(check(expression)[0]?.message ?? '', /direct call with two literal names/)
  }
})

test('P9-6/D39: a module edge the modules diagram lacks fails at its file and line', () => {
  const result = extractTree({
    ...GOOD,
    'Library.Catalogue/Application/Lend.cs': lines(
      'using Library.Lending;',
      '',
      'namespace Library.Catalogue;',
      '',
      'internal static class Lend',
      '{',
      '}',
    ),
  })
  assert.deepEqual(result.violations, [
    { file: 'Library.Catalogue/Application/Lend.cs', line: 1, rule: 'CS-module-edge', message: 'module edge not in modules: catalogue --> lending' },
  ])
  assert.deepEqual(result.modules.notDesigned, ['catalogue --> lending'])
  assert.equal(result.modules.built.length, 6)
})

test('P9-6/D39: a component edge through a using directive fails', () => {
  const result = extractTree({
    ...GOOD,
    'Library.Lending/Patron/Application/Hold.cs': lines(
      'using Library.Lending.Book;',
      '',
      'namespace Library.Lending.Patron;',
      '',
      'internal static class Hold',
      '{',
      '}',
    ),
  })
  assert.deepEqual(result.violations, [
    { file: 'Library.Lending/Patron/Application/Hold.cs', line: 1, rule: 'CS-component-edge', message: 'component edge not in lending-components: patron --> book' },
  ])
})

test('P9-6/D39: a component edge through a qualified name fails (Book.LendingBook in Library.Lending.Patron)', () => {
  const result = extractTree({
    ...GOOD,
    'Library.Lending/Patron/Application/Hold.cs': lines(
      'namespace Library.Lending.Patron;',
      '',
      'internal static class Hold',
      '{',
      '    internal static Book.LendingBook? Find() => null;',
      '}',
    ),
  })
  assert.deepEqual(result.violations, [
    { file: 'Library.Lending/Patron/Application/Hold.cs', line: 5, rule: 'CS-component-edge', message: 'component edge not in lending-components: patron --> book' },
  ])
})

test('P9-6/D39: an ancestor namespace\'s type named without a using is a reference to it (patron --> root)', () => {
  const result = extractTree({
    ...GOOD,
    'Library.Lending/Patron/Infrastructure/Patrons.cs': lines(
      'namespace Library.Lending.Patron;',
      '',
      'internal sealed class PatronsAdapter',
      '{',
      '    private readonly LendingDatabase _database;',
      '}',
    ),
  })
  assert.deepEqual(result.violations, [
    { file: 'Library.Lending/Patron/Infrastructure/Patrons.cs', line: 5, rule: 'CS-component-edge', message: 'component edge not in lending-components: patron --> root' },
  ])
})

test('P9-6: a namespace that does not match the file\'s folder fails', () => {
  const result = extractTree({
    ...GOOD,
    'Library.Catalogue/Domain/Isbn.cs': lines('namespace Library.Catalogue.Domain;', '', 'public sealed record Isbn(string Value);'),
  })
  assert.deepEqual(result.violations, [
    {
      file: 'Library.Catalogue/Domain/Isbn.cs',
      line: 1,
      rule: 'CS-layout',
      message: 'namespace Library.Catalogue.Domain does not match the file\'s place: Library.Catalogue/Domain/Isbn.cs is in namespace Library.Catalogue',
    },
  ])
})

test('P9-6: a file without a namespace may not declare a type', () => {
  const result = extractTree({ ...GOOD, 'Library.Commons/Loose.cs': lines('public sealed class Loose', '{', '}') })
  assert.deepEqual(result.violations, [
    { file: 'Library.Commons/Loose.cs', line: 1, rule: 'CS-layout', message: 'a file that declares a type declares its namespace' },
  ])
})

test('P9-6: a Library namespace no file declares fails; System names are ignored', () => {
  const result = extractTree({
    ...GOOD,
    'Library.Catalogue/Application/Ghost.cs': lines(
      'using System.Text;',
      'using Library.Commons.Ghosts;',
      '',
      'namespace Library.Catalogue;',
      '',
      'internal static class Ghost',
      '{',
      '}',
    ),
  })
  assert.deepEqual(result.violations, [
    { file: 'Library.Catalogue/Application/Ghost.cs', line: 2, rule: 'CS-unknown-name', message: 'unknown namespace or type: Library.Commons.Ghosts' },
  ])
})

test('P9-6: a project directory the extractor does not know fails', () => {
  const result = extractTree({ ...GOOD, 'Library.Extras/Extra.cs': lines('namespace Library.Extras;', '', 'public sealed class Extra', '{', '}') })
  assert.deepEqual(result.violations, [
    { file: 'Library.Extras', line: 1, rule: 'CS-layout', message: 'unknown project (projects: Library, Library.Commons, Library.Catalogue, Library.Lending)' },
  ])
})

test('P9-6: a manifest entry that is not a string literal fails closed and yields no event edge', () => {
  const result = extractTree({
    ...GOOD,
    'Library.Lending/LendingModule.cs': lendingModule('["book"] = new string[] { Duplicate },'),
  })
  assert.deepEqual(result.violations, [
    {
      file: 'Library.Lending/LendingModule.cs',
      line: 10,
      rule: 'CS-manifest-literal',
      message: 'manifest is not literal: new Manifest(<publishes>, <handles>) with literal dictionaries',
    },
  ])
  assert.deepEqual(result.events.built, [])
})

test('P9-6/D39: an event edge the events diagram lacks fails', () => {
  const result = extractTree({
    ...GOOD,
    'Library.Lending/LendingModule.cs': lendingModule('["book"] = new string[] { "BookDuplicateHoldFound", "BookReturned" },'),
  })
  assert.deepEqual(result.violations, [
    { file: 'Library.Lending/LendingModule.cs', line: 10, rule: 'CS-event-edge', message: 'event edge not in events: book --> BookReturned' },
  ])
})

test('P9-6/D39: a created table in no designed edge fails', () => {
  const result = extractTree({
    ...GOOD,
    'Library.Lending/LendingDatabase.cs': lendingDatabase(
      'database.Exec("CREATE TABLE IF NOT EXISTS lending_cache (id TEXT PRIMARY KEY)");',
      '"books"',
    ),
  })
  assert.deepEqual(result.violations, [
    { file: 'Library.Lending/LendingDatabase.cs', line: 11, rule: 'CS-factory-sql', message: 'factory SQL: table not in data: lending_cache' },
    { file: 'Library.Lending/LendingDatabase.cs', line: 11, rule: 'CS-data-edge', message: 'table not in data: lending --> lending_cache' },
  ])
})

test('P9-6: an owner list naming a table never created fails, and so does one that is not literal', () => {
  const missing = extractTree({ ...GOOD, 'Library.Lending/LendingDatabase.cs': lendingDatabase('', '"books", "patrons"') })
  assert.deepEqual(missing.violations, [
    { file: 'Library.Lending/LendingDatabase.cs', line: 14, rule: 'CS-factory-sql', message: 'owner list names a table never created: patrons' },
  ])
  const computed = extractTree({ ...GOOD, 'Library.Lending/LendingDatabase.cs': lendingDatabase('', '"books", Name') })
  assert.deepEqual(computed.violations, [
    { file: 'Library.Lending/LendingDatabase.cs', line: 9, rule: 'CS-data-edge', message: 'table not in data: lending --> books' },
    {
      file: 'Library.Lending/LendingDatabase.cs',
      line: 12,
      rule: 'CS-factory-sql',
      message: 'owner list is not literal: CreateOwnerSql("<owner>", new string[] { "<table>", ... }, ...)',
    },
  ])
})

test('P9-6: plainString reads a plain literal and refuses verbatim, raw and other escapes', () => {
  assert.equal(plainString('x = "say \\"hi\\" \\\\ now";', 4), 'say "hi" \\ now')
  assert.equal(plainString('x = @"a";', 4), null)
  assert.equal(plainString('x = """a""";', 4), null)
  assert.equal(plainString('x = "a\\nb";', 4), null)
})

test('P9-6/D40: the lending root may name Commons and Catalogue types; no other root edge is allowed', () => {
  const allowed = extractTree({
    ...GOOD,
    'Library.Lending/LendingModule.cs': lines('using Library.Catalogue;', 'using Library.Commons;', lendingModule('["book"] = new string[] { "BookDuplicateHoldFound" },')),
  })
  assert.deepEqual(allowed.violations, [])
  assert.equal(allowed.components.notDesigned.length, 0)
  assert.ok(allowed.modules.built.includes('lending --> commons'))

  const main = extractTree({
    ...GOOD,
    'Library.Lending/LendingModule.cs': lines('using Library;', lendingModule('["book"] = new string[] { "BookDuplicateHoldFound" },')),
  })
  assert.deepEqual(main.violations, [
    { file: 'Library.Lending/LendingModule.cs', line: 1, rule: 'CS-module-edge', message: 'module edge not in modules: lending --> main' },
    { file: 'Library.Lending/LendingModule.cs', line: 1, rule: 'CS-component-edge', message: 'component edge not in lending-components: root --> main' },
  ])
})

test('P9-6/S-10: Tables.All must list exactly the data contract\'s tables, as a literal', () => {
  const short = extractTree({ ...GOOD, 'Library.Commons/Tables.cs': tableList([...DATA_TABLES.slice(1), 'lending_cache']) })
  assert.deepEqual(short.violations, [
    { file: 'Library.Commons/Tables.cs', line: 1, rule: 'CS-table-list', message: 'Tables.All lacks a table of data: catalogue_book' },
    { file: 'Library.Commons/Tables.cs', line: 18, rule: 'CS-table-list', message: 'Tables.All lists a table not in data: lending_cache' },
  ])
  const computed = extractTree({ ...GOOD, 'Library.Commons/Tables.cs': tableList(DATA_TABLES).replace('"books"', 'Books') })
  assert.deepEqual(computed.violations, [
    { file: 'Library.Commons/Tables.cs', line: 1, rule: 'CS-table-list', message: 'Tables.All is not a literal list: All { get; } = new[] { "<table>", ... }' },
  ])
  const withoutList = Object.fromEntries(Object.entries(GOOD).filter(([file]) => file !== 'Library.Commons/Tables.cs'))
  assert.deepEqual(extractTree(withoutList).violations, [
    { file: 'Library.Commons/Tables.cs', line: 1, rule: 'CS-table-list', message: 'Tables.All is missing (S-10)' },
  ])
})

/** The violations of GOOD with one more file (or one replaced). */
function violationsWith(file: string, text: string): DotnetResult['violations'] {
  return extractTree({ ...GOOD, [file]: text }).violations
}

/** A file in a Lending component folder whose line 5 is `member`. */
function memberFile(namespace: string, member: string): string {
  return lines(`namespace ${namespace};`, '', 'internal static class Probe', '{', `    ${member}`, '}')
}

const FACTORY_FILE = 'Library.Lending/LendingDatabase.cs'
const PATRON_FILE = 'Library.Lending/Patron/Application/Probe.cs'

test('P9-6 review R1: global using is refused, wherever it stands', () => {
  assert.deepEqual(violationsWith('Library.Lending/Book/Domain/Usings.cs', lines('global using Library.Lending.Book;', '', 'namespace Library.Lending.Book;')), [
    {
      file: 'Library.Lending/Book/Domain/Usings.cs',
      line: 1,
      rule: 'CS-refused-form',
      message: 'global using applies to every file of the project; write a using in each file (P9-6 review R1)',
    },
  ])
})

test('P9-6 review R2: a raw, verbatim or interpolated literal in a factory is refused, never skipped', () => {
  const refused = {
    file: FACTORY_FILE,
    line: 11,
    rule: 'CS-factory-sql',
    message: 'a factory string literal must be a plain "..." literal, so this check reads its SQL; a raw, verbatim or interpolated literal, or another escape, hides it (P9-6 review R2)',
  }
  for (const statement of [
    'database.Exec("""CREATE TABLE IF NOT EXISTS lending_cache (id TEXT PRIMARY KEY)""");',
    'database.Exec(@"CREATE TABLE IF NOT EXISTS lending_cache (id TEXT PRIMARY KEY)");',
    'database.Exec($"CREATE TABLE IF NOT EXISTS {Name} (id TEXT PRIMARY KEY)");',
  ]) {
    assert.deepEqual(violationsWith(FACTORY_FILE, lendingDatabase(statement, '"books"')), [refused], statement)
  }
})

test('P9-6 review R3: an extension method and an extension block are refused', () => {
  const refused = {
    file: PATRON_FILE,
    line: 5,
    rule: 'CS-refused-form',
    message: 'an extension method reaches its namespace\'s callers without a name the extractor can see (P9-6 review R3)',
  }
  assert.deepEqual(violationsWith(PATRON_FILE, memberFile('Library.Lending.Patron', 'internal static string Key(this PatronId id) => id.Value;')), [refused])
  assert.deepEqual(violationsWith(PATRON_FILE, memberFile('Library.Lending.Patron', 'extension(PatronId id) { internal string Key => id.Value; }')), [refused])
})

test('P9-6 review R4: a manifest built any other way than the one literal is refused', () => {
  const at = (rule: string, message: string): DotnetResult['violations'] => [{ rule, file: PATRON_FILE, line: 5, message }]
  assert.deepEqual(
    violationsWith(PATRON_FILE, memberFile('Library.Lending.Patron', 'internal static readonly object Other = new Library.Commons.Manifest(null!, null!);')),
    at('CS-manifest-literal', 'new Manifest(...) outside the module manifests (CatalogueModule.cs, LendingModule.cs)'),
  )
  assert.deepEqual(
    violationsWith(PATRON_FILE, memberFile('Library.Lending.Patron', 'internal static readonly object Other = new global::Library.Commons.Manifest(null!, null!);')),
    at('CS-manifest-literal', 'new Manifest(...) outside the module manifests (CatalogueModule.cs, LendingModule.cs)'),
  )
  assert.deepEqual(
    violationsWith(PATRON_FILE, memberFile('Library.Lending.Patron', 'internal static readonly Manifest Other = new(null!, null!);')),
    at('CS-refused-form', 'target-typed new(...): name the type, so a manifest cannot be built where the events check does not read it (P9-6 review R4)'),
  )
  assert.deepEqual(
    violationsWith(PATRON_FILE, memberFile('Library.Lending.Patron', 'internal static Manifest Copy(Manifest manifest) => manifest with { Publishes = null! };')),
    at('CS-refused-form', 'a with-expression on a manifest builds one the events check cannot read (P9-6 review R4)'),
  )
  // A with-expression that sets no Manifest member (LendingPatron's `patron with { Holds = ... }`) is fine.
  assert.deepEqual(violationsWith(PATRON_FILE, memberFile('Library.Lending.Patron', 'internal static PatronId Copy(PatronId id) => id with { Value = "x" };')), [])
  const second = lines(
    lendingModule('["book"] = new string[] { "BookDuplicateHoldFound" },'),
    'internal static class Spare',
    '{',
    '    internal static readonly object Other = new Manifest(null!, null!);',
    '}',
  )
  assert.deepEqual(violationsWith('Library.Lending/LendingModule.cs', second), [
    { file: 'Library.Lending/LendingModule.cs', line: 21, rule: 'CS-manifest-literal', message: 'manifest is not literal: one new Manifest(...) per manifest file' },
  ])
})

test('P9-6 review R5: each factory statement passes G4\'s factory check, ?1-style placeholders included', () => {
  const sql = (statement: string): DotnetResult['violations'] => violationsWith(FACTORY_FILE, lendingDatabase(statement, '"books"'))
  const at = (...messages: string[]): DotnetResult['violations'] => messages.map((message) => ({ rule: 'CS-factory-sql', file: FACTORY_FILE, line: 11, message }))
  assert.deepEqual(sql('database.Prepare("SELECT * FROM lending_outbox WHERE event_id = ?1 AND seq = ?2");'), [])
  assert.deepEqual(sql(`database.Exec("ATTACH DATABASE 'catalogue.sqlite' AS c");`), at('factory SQL: SQL G4 cannot analyse (ATTACH)'))
  // P9-6 confirm C1: a null-conditional call is checked too.
  assert.deepEqual(sql(`database?.Exec("ATTACH DATABASE 'catalogue.sqlite' AS c");`), at('factory SQL: SQL G4 cannot analyse (ATTACH)'))
  assert.deepEqual(
    sql('database.Prepare("SELECT * FROM c.catalogue_book");'),
    at('factory SQL: table not in data: c', 'factory SQL: table of another owner: catalogue_book (owned by catalogue)'),
  )
  assert.deepEqual(
    sql('database.Prepare("SELECT * FROM catalogue_book");'),
    at('factory SQL: table of another owner: catalogue_book (owned by catalogue)'),
  )
})

test('P9-6 review R7: a top-level Lending file other than the root, the factory and TestAccess.cs is refused', () => {
  assert.deepEqual(violationsWith('Library.Lending/Helpers.cs', lines('namespace Library.Lending;', '', 'internal static class Helpers', '{', '}')), [
    {
      file: 'Library.Lending/Helpers.cs',
      line: 1,
      rule: 'CS-layout',
      message: 'a top-level Lending file is one of LendingModule.cs, LendingDatabase.cs, TestAccess.cs, as Node\'s lending/ holds only index.ts, database.ts and module.ts',
    },
  ])
})

test('P9-6 review R8: a virtual table is a created table, and ALTER TABLE is refused', () => {
  assert.deepEqual(violationsWith(FACTORY_FILE, lendingDatabase('database.Exec("CREATE VIRTUAL TABLE lending_search USING fts5(body)");', '"books"')), [
    { file: FACTORY_FILE, line: 11, rule: 'CS-factory-sql', message: 'factory SQL: SQL G4 cannot analyse (statement)' },
    { file: FACTORY_FILE, line: 11, rule: 'CS-data-edge', message: 'table not in data: lending --> lending_search' },
  ])
  assert.deepEqual(violationsWith(FACTORY_FILE, lendingDatabase('database.Exec("ALTER TABLE books RENAME TO lending_books");', '"books"')), [
    { file: FACTORY_FILE, line: 11, rule: 'CS-factory-sql', message: 'factory SQL: SQL G4 cannot analyse (statement)' },
  ])
})

test('P9-6 review R10: using static, a using alias and global:: are references; a ?. member is not', () => {
  const patronToBook = (line: number): DotnetResult['violations'] => [
    { file: PATRON_FILE, line, rule: 'CS-component-edge', message: 'component edge not in lending-components: patron --> book' },
  ]
  const usingFile = (directive: string): string => lines(directive, '', 'namespace Library.Lending.Patron;', '', 'internal static class Probe', '{', '}')
  assert.deepEqual(violationsWith(PATRON_FILE, usingFile('using static Library.Lending.Book.LendingBook;')), patronToBook(1))
  assert.deepEqual(violationsWith(PATRON_FILE, usingFile('using Found = Library.Lending.Book.LendingBook;')), patronToBook(1))
  assert.deepEqual(
    violationsWith(PATRON_FILE, memberFile('Library.Lending.Patron', 'internal static global::Library.Lending.Book.LendingBook? Find() => null;')),
    patronToBook(5),
  )
  // From the global namespace, Book is no namespace: C# would not find it either.
  assert.deepEqual(violationsWith(PATRON_FILE, memberFile('Library.Lending.Patron', 'internal static global::Book.LendingBook? Find() => null;')), [])
  // `hold?.Book.LendingBook` is a member of a value; without the ?. skip it would read as patron --> book.
  assert.deepEqual(violationsWith(PATRON_FILE, memberFile('Library.Lending.Patron', 'internal static object? Find(Probe? hold) => hold?.Book.LendingBook;')), [])
})

test('#99: a designed component edge admits public types and refuses internal adapters', () => {
  const file = 'Library.Lending/Book/Application/Probe.cs'
  const space = 'Library.Lending.Patron'
  const run = (directive: string, type: string) => extractTree({
    ...GOOD,
    'Library.Lending/Patron/Infrastructure/Store.cs': lines('namespace ' + space + ';', 'sealed class Store {}'),
    [file]: lines(directive, 'namespace Library.Lending.Book;', 'internal record Probe(' + type + ' Current);'),
  }).violations
  for (const [directive, type, line] of [
    ['using ' + space + ';', 'Store', 3],
    ['', 'Patron.Store', 3],
    ['using P = global::' + space + ';', 'P.Store', 3],
    ['using P = ' + space + ';', 'P::Store', 3],
    ['using S = ' + space + '.Store;', 'S', 1],
  ] as const) {
    assert.deepEqual(run(directive, type), [{
      file, line, rule: 'CS-component-edge', message: 'reference to internal type of another component: ' + space + '.Store',
    }])
  }
  assert.deepEqual(run('using ' + space + ';', 'PatronId'), [])
})

test('#99: infrastructure cannot name a foreign database factory even as a type', () => {
  const file = 'Library.Lending/Book/Infrastructure/Probe.cs'
  const factory = 'Library.Catalogue/CatalogueDatabase.cs'
  const result = extractTree({
    ...GOOD,
    [factory]: lines('namespace Library.Catalogue;', 'public sealed class CatalogueDatabase {}'),
    [file]: lines('using Library.Catalogue;', 'namespace Library.Lending.Book;', 'internal record Probe(CatalogueDatabase Db);'),
  })
  assert.deepEqual(result.violations, [{
    file, line: 3, rule: 'CS-module-edge', message: 'reference to database factory of another module: Library.Catalogue.CatalogueDatabase',
  }])
})

test('#99: a public generic type cannot expose an internal peer type of the same name', () => {
  const file = 'Library.Lending/Book/Application/Probe.cs'
  const result = extractTree({ ...GOOD,
    'Library.Lending/Patron/Domain/Detail.cs': lines('namespace Library.Lending.Patron;',
      'internal class Detail {}', 'public class Detail<T> {}'),
    [file]: lines('using Library.Lending.Patron;', 'namespace Library.Lending.Book;', 'internal record Probe(Detail Value);'),
  })
  assert.deepEqual(result.violations, [{ file, line: 3, rule: 'CS-component-edge',
    message: 'reference to internal type of another component: Library.Lending.Patron.Detail' }])
})

test('#99: imported types do not turn value declarations and local calls into component references', () => {
  const result = extractTree({ ...GOOD,
    'Library.Lending/Patron/Infrastructure/Names.cs': lines('namespace Library.Lending.Patron;',
      'internal class PatronsAdapter {}', 'internal delegate string FindAvailableBook();'),
    'Library.Lending/Book/Application/Names.cs': lines('using Library.Lending.Patron;', 'namespace Library.Lending.Book;',
      'internal class Probe {', 'public string PatronsAdapter { get; } = "";',
      'public string Read(string PatronsAdapter) => PatronsAdapter;',
      'public string FindAvailableBook() => this.PatronsAdapter;',
      'public string Invoke(string PatronsAdapter) => string.Concat(PatronsAdapter);',
      'public string Join(string PatronsAdapter) => string.Concat(PatronsAdapter, PatronsAdapter, PatronsAdapter);',
      'public string Compare(int a, int b, string PatronsAdapter) => string.Concat(a < b, PatronsAdapter);',
      'public string CompareBoth(int a, int b, string PatronsAdapter) => string.Concat(a < b, PatronsAdapter, b > a);',
      'public object Box(string PatronsAdapter) => new System.Tuple<string>(PatronsAdapter);',
      'public string Both() => string.Concat("", FindAvailableBook());', '}'),
  })
  assert.deepEqual(result.violations, [])
})

test('#99: constructors with initializers, type operators and generic type arguments name peer types', () => {
  const file = 'Library.Lending/Book/Application/Probe.cs'
  for (const expression of ['new Store { Name = "x" }', 'new Store()', 'typeof(Store)',
    'typeof(System.Tuple<int, Store, int>)', '(Store)value',
    'object.Equals(null, System.Tuple.Create<int, Store, int[]>(0, null!, null!))',
    'object.Equals(null, System.Tuple.Create<int, Store, (bool, int[,]?)>(0, null!, default))']) {
    const result = extractTree({ ...GOOD,
      'Library.Lending/Patron/Domain/Store.cs': lines('namespace Library.Lending.Patron;', 'internal class Store { public string Name = ""; }'),
      [file]: lines('using Library.Lending.Patron;', 'namespace Library.Lending.Book;', 'internal class Probe {',
        'object Read(object value) => ' + expression + ';', '}'),
    })
    assert.deepEqual(result.violations, [{ file, line: 4, rule: 'CS-component-edge',
      message: 'reference to internal type of another component: Library.Lending.Patron.Store' }], expression)
  }
})

test('#99: a typed catch names a peer exception even with no variable', () => {
  const file = 'Library.Lending/Book/Application/Probe.cs'
  const result = extractTree({ ...GOOD,
    'Library.Lending/Patron/Domain/Problem.cs': lines('namespace Library.Lending.Patron;', 'internal class Problem : System.Exception {}'),
    [file]: lines('using Library.Lending.Patron;', 'namespace Library.Lending.Book;',
      'internal class Probe { void Read() { try {} catch (Problem) {} } }'),
  })
  assert.deepEqual(result.violations, [{ file, line: 3, rule: 'CS-component-edge',
    message: 'reference to internal type of another component: Library.Lending.Patron.Problem' }])
})

test('#99: inferring the database type still requires naming its factory', () => {
  const file = 'Library.Lending/Book/Infrastructure/Probe.cs'
  const result = extractTree({ ...GOOD,
    'Library.Catalogue/CatalogueDatabase.cs': lines('namespace Library.Catalogue;',
      'public class CatalogueDatabase { public static CatalogueDatabase OpenCatalogue(string path) => new CatalogueDatabase(); }'),
    [file]: lines('using Library.Catalogue;', 'namespace Library.Lending.Book;', 'internal class Probe {',
      'void Read(string path) { var handle = CatalogueDatabase.OpenCatalogue(path); }', '}'),
  })
  assert.deepEqual(result.violations, [{ file, line: 4, rule: 'CS-module-edge',
    message: 'reference to database factory of another module: Library.Catalogue.CatalogueDatabase' }])
})

// G2 for C# (#94): Catalogue's application port and infrastructure adapter, for the layer fixtures.
const CATALOGUE_PORTS = { 'Library.Catalogue/Application/Ports.cs': lines('namespace Library.Catalogue;', '', 'internal interface Books', '{', '}') }
const CATALOGUE_STORE = { 'Library.Catalogue/Infrastructure/Store.cs': lines('namespace Library.Catalogue;', '', 'internal sealed class BooksAdapter : Books', '{', '}') }

/** The violations of GOOD with Catalogue's port and adapter and one more Catalogue file declaring Probe. */
function catalogueWith(file: string, member: string): DotnetResult['violations'] {
  return extractTree({ ...GOOD, ...CATALOGUE_PORTS, ...CATALOGUE_STORE, [file]: memberFile('Library.Catalogue', member) }).violations
}

const LAYER_FILE = 'Library.Catalogue/Domain/Probe.cs'

test('#94 G2: a domain file naming an application type (unqualified, same namespace) fails', () => {
  assert.deepEqual(catalogueWith(LAYER_FILE, 'internal static Books? Find() => null;'), [
    { file: LAYER_FILE, line: 5, rule: 'CS-layer-edge', message: 'layer reference not in layers: domain -> application (catalogue)' },
  ])
})

test('#94 G2: a domain file naming an infrastructure type by its qualified name fails', () => {
  assert.deepEqual(catalogueWith(LAYER_FILE, 'internal static Library.Catalogue.BooksAdapter? Find() => null;'), [
    { file: LAYER_FILE, line: 5, rule: 'CS-layer-edge', message: 'layer reference not in layers: domain -> infrastructure (catalogue)' },
  ])
})

test('#94 G2: application -> domain and infrastructure -> application are layers edges and pass', () => {
  // GOOD's BookId is Catalogue's domain; CATALOGUE_STORE's adapter already implements the application port.
  assert.deepEqual(catalogueWith('Library.Catalogue/Application/Probe.cs', 'internal static BookId? Find() => null;'), [])
  assert.deepEqual(catalogueWith('Library.Catalogue/Infrastructure/Probe.cs', 'internal static Books? Find() => null;'), [])
})

test('#94 G2: a Lending component\'s layers are checked within the component', () => {
  const rule = 'Library.Lending/Patron/Domain/Rule.cs'
  const result = extractTree({
    ...GOOD,
    [PATRON_FILE]: memberFile('Library.Lending.Patron', 'internal static PatronId? Find() => null;'),
    [rule]: lines('namespace Library.Lending.Patron;', '', 'internal static class Rule', '{', '    internal static Probe? Find() => null;', '}'),
  })
  assert.deepEqual(result.violations, [
    { file: rule, line: 5, rule: 'CS-layer-edge', message: 'layer reference not in layers: domain -> application (patron)' },
  ])
})

test('#94 G2: a folder under a component that is not a layer fails', () => {
  assert.deepEqual(violationsWith('Library.Catalogue/Helpers/Probe.cs', memberFile('Library.Catalogue', 'internal static int Count => 0;')), [
    { file: 'Library.Catalogue/Helpers/Probe.cs', line: 1, rule: 'CS-layout', message: 'Library.Catalogue/Helpers is not a layer folder (Domain, Application, Infrastructure, Web)' },
  ])
  assert.deepEqual(violationsWith('Library.Lending/Patron/Helpers/Probe.cs', memberFile('Library.Lending.Patron', 'internal static int Count => 0;')), [
    { file: 'Library.Lending/Patron/Helpers/Probe.cs', line: 1, rule: 'CS-layout', message: 'Library.Lending/Patron/Helpers is not a layer folder (Domain, Application, Infrastructure, Web)' },
  ])
})

test('#94 G2: a layer may not use a built-in, by using, by name or Guid.NewGuid', () => {
  const builtin = (line: number, name: string): DotnetResult['violations'] => [
    { file: LAYER_FILE, line, rule: 'CS-builtin', message: `built-in not allowed in domain: ${name} (use a port: Clock, IdGenerator, the module's capability)` },
  ]
  assert.deepEqual(
    violationsWith(LAYER_FILE, lines('using System.IO;', '', 'namespace Library.Catalogue;', '', 'internal static class Probe', '{', '}')),
    builtin(1, 'System.IO'),
  )
  assert.deepEqual(violationsWith(LAYER_FILE, memberFile('Library.Catalogue', 'internal static string Read() => File.ReadAllText("x");')), builtin(5, 'File'))
  assert.deepEqual(violationsWith(LAYER_FILE, memberFile('Library.Catalogue', 'internal static Guid Next() => Guid.NewGuid();')), builtin(5, 'Guid.NewGuid'))
  assert.deepEqual(violationsWith(LAYER_FILE, memberFile('Library.Catalogue', 'internal static void Log() => Console.WriteLine("x");')), builtin(5, 'Console'))
  // #94 confirm Z2: an allow-list, not a deny-list: a using of any other System namespace fails, also with
  // global::, and so does a qualified name outside the allowed namespaces; System.Text and Math are fine.
  for (const [using, name] of [
    ['using System.Formats.Tar;', 'System.Formats.Tar'],
    ['using System.Resources;', 'System.Resources'],
    ['using global::System.Xml;', 'System.Xml'],
    ['using Microsoft.Win32;', 'Microsoft.Win32'],
  ]) {
    assert.deepEqual(
      violationsWith(LAYER_FILE, lines(using ?? '', '', 'namespace Library.Catalogue;', '', 'internal static class Probe', '{', '}')),
      builtin(1, name ?? ''),
    )
  }
  assert.deepEqual(
    violationsWith(LAYER_FILE, memberFile('Library.Catalogue', 'internal static object Load() => System.Runtime.Loader.AssemblyLoadContext.Default;')),
    builtin(5, 'System.Runtime.Loader.AssemblyLoadContext.Default'),
  )
  assert.deepEqual(
    violationsWith(LAYER_FILE, lines('using System.Text;', '', 'namespace Library.Catalogue;', '', 'internal static class Probe', '{',
      '    internal static int Max(int a, int b) => Math.Max(a, b) + System.Text.Encoding.UTF8.GetByteCount("x");', '}')),
    [],
  )
  // The rule cannot tell System.Math (a type) from System.IO (a namespace) past two segments, so it fails
  // closed: write Math.Max.
  assert.deepEqual(
    violationsWith(LAYER_FILE, memberFile('Library.Catalogue', 'internal static int Max(int a, int b) => System.Math.Max(a, b);')),
    builtin(5, 'System.Math.Max'),
  )
  // #94 confirm-3: an alias of a System name is refused (it hides what follows it), and a handler subclass
  // reaches the network without HttpClient.
  assert.deepEqual(
    violationsWith(LAYER_FILE, lines('using IO = System.IO;', '', 'namespace Library.Catalogue;', '', 'internal static class Probe', '{',
      '    internal static string Read() => IO.File.ReadAllText("x");', '}')),
    builtin(1, 'System.IO'),
  )
  for (const alias of ['using IO = global::System.IO;', 'using S = global::System;']) {
    assert.equal(
      violationsWith(LAYER_FILE, lines(alias, '', 'namespace Library.Catalogue;', '', 'internal static class Probe', '{', '}')).length,
      1,
      alias,
    )
  }
  assert.deepEqual(
    violationsWith(LAYER_FILE, memberFile('Library.Catalogue', 'private sealed class Probe2 : DelegatingHandler { }')),
    builtin(5, 'DelegatingHandler'),
  )
  // #94 confirm Z1: XML and data APIs that reach the file system.
  assert.deepEqual(
    violationsWith(LAYER_FILE, lines('using System.Xml.Linq;', '', 'namespace Library.Catalogue;', '', 'internal static class Probe', '{', '}')),
    builtin(1, 'System.Xml.Linq'),
  )
  assert.deepEqual(
    violationsWith(LAYER_FILE, memberFile('Library.Catalogue', 'internal static object Load() => System.Data.DataSet.ReadXml("x");')),
    builtin(5, 'System.Data.DataSet.ReadXml'),
  )
})

test('#94 G2: a member named like a type, after `.`, is neither a layer reference nor a built-in', () => {
  assert.deepEqual(catalogueWith(LAYER_FILE, 'internal static object? Find(Probe probe) => probe.Books;'), [])
  assert.deepEqual(catalogueWith(LAYER_FILE, 'internal static object? Find(Probe probe) => probe.File;'), [])
})

/** One built-in finding, as G2's C# rule words it for a role. */
function builtinAt(file: string, line: number, role: string, name: string): DotnetResult['violations'][number] {
  return { file, line, rule: 'CS-builtin', message: `built-in not allowed in ${role}: ${name} (use a port: Clock, IdGenerator, the module's capability)` }
}

/** A Catalogue layer file with one using (line 1) and, on line 7, one member. */
function catalogueUsing(directive: string, member = ''): string {
  return lines(directive, '', 'namespace Library.Catalogue;', '', 'internal static class Probe', '{', `    ${member}`, '}')
}

/** Catalogue's face and manifest, with the face type CatalogueFacade. */
const CATALOGUE_MODULE = {
  'Library.Catalogue/CatalogueModule.cs': lines(
    'using Library.Commons;',
    '',
    'namespace Library.Catalogue;',
    '',
    'public interface CatalogueFacade',
    '{',
    '}',
    '',
    'public static class CatalogueModule',
    '{',
    '    private static readonly Manifest CatalogueManifest = new Manifest(',
    '        new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal)',
    '        {',
    '            ["catalogue"] = new string[] { "BookInstanceAddedToCatalogue" },',
    '        },',
    '        new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal));',
    '}',
  ),
}

const PATRON_FACE = 'Library.Lending/Patron/Face.cs'
const PATRON_RULE = 'Library.Lending/Patron/Domain/Rule.cs'

test('#94 review Y1: Catalogue\'s top holds only its module file, its factory and TestAccess.cs', () => {
  assert.deepEqual(violationsWith('Library.Catalogue/Disk.cs', memberFile('Library.Catalogue', 'internal static int Count => 0;')), [
    {
      file: 'Library.Catalogue/Disk.cs',
      line: 1,
      rule: 'CS-layout',
      message: 'a top-level Catalogue file is one of CatalogueModule.cs, CatalogueDatabase.cs, TestAccess.cs, as Node\'s catalogue/ holds only index.ts, database.ts and module.ts',
    },
  ])
})

test('#94 review Y1: a layer names its module\'s factory only as a type, from infrastructure (Node\'s G1)', () => {
  const factory = { 'Library.Catalogue/CatalogueDatabase.cs': lines('namespace Library.Catalogue;', '', 'public sealed class CatalogueDatabase', '{', '}') }
  const withFactory = (file: string, member: string): DotnetResult['violations'] =>
    extractTree({ ...GOOD, ...factory, [file]: memberFile('Library.Catalogue', member) }).violations
  const refused = (file: string): DotnetResult['violations'] => [{
    file,
    line: 5,
    rule: 'CS-layer-edge',
    message: 'layer names its module\'s factory: CatalogueDatabase (Node: database.ts only from its module face, or as a type from infrastructure)',
  }]
  assert.deepEqual(withFactory(LAYER_FILE, 'internal static CatalogueDatabase? Find() => null;'), refused(LAYER_FILE))
  const infrastructure = 'Library.Catalogue/Infrastructure/Probe.cs'
  assert.deepEqual(withFactory(infrastructure, 'internal static CatalogueDatabase? Find() => null;'), [])
  assert.deepEqual(withFactory(infrastructure, 'internal static object Open() => CatalogueDatabase.Open("x");'), refused(infrastructure))
})

test('#94 review Y2: an attribute names its type with or without the Attribute suffix', () => {
  const mapped = { 'Library.Catalogue/Infrastructure/Mapped.cs': lines('namespace Library.Catalogue;', '', 'internal sealed class MappedAttribute : Attribute', '{', '}') }
  for (const attribute of ['[Mapped]', '[Mapped(1)]', '[Library.Catalogue.Mapped]']) {
    const result = extractTree({ ...GOOD, ...mapped, [LAYER_FILE]: lines('namespace Library.Catalogue;', '', attribute, 'internal static class Probe', '{', '}') })
    assert.deepEqual(result.violations, [
      { file: LAYER_FILE, line: 3, rule: 'CS-layer-edge', message: 'layer reference not in layers: domain -> infrastructure (catalogue)' },
    ], attribute)
  }
})

test('#94 review Y3: every new Guid is refused in a layer: CreateVersion7, a using static and an alias', () => {
  assert.deepEqual(
    violationsWith(LAYER_FILE, memberFile('Library.Catalogue', 'internal static Guid Next() => Guid.CreateVersion7();')),
    [builtinAt(LAYER_FILE, 5, 'domain', 'Guid.CreateVersion7')],
  )
  assert.deepEqual(violationsWith(LAYER_FILE, catalogueUsing('using static System.Guid;', 'internal static Guid Next() => NewGuid();')), [
    builtinAt(LAYER_FILE, 1, 'domain', 'System.Guid'),
    builtinAt(LAYER_FILE, 7, 'domain', 'Guid.NewGuid'),
  ])
  assert.deepEqual(violationsWith(LAYER_FILE, catalogueUsing('using G = System.Guid;', 'internal static G Next() => G.NewGuid();')), [
    builtinAt(LAYER_FILE, 1, 'domain', 'System.Guid'),
    builtinAt(LAYER_FILE, 7, 'domain', 'Guid.NewGuid'),
  ])
})

test('#94 review Y4: P/Invoke is refused in every file of src', () => {
  const native = (file: string, line: number, word: string): DotnetResult['violations'][number] => ({
    file,
    line,
    rule: 'CS-refused-form',
    message: `${word}: P/Invoke (DllImport, LibraryImport, extern, System.Runtime.InteropServices) runs native code no gate reads (#94 review Y4)`,
  })
  const usingFile = lines('using System.Runtime.InteropServices;', '', 'namespace Library.Lending.Patron;', '', 'internal static class Probe', '{', '}')
  // The System allow-list (#94 confirm-2 Z2) refuses the using as well.
  assert.deepEqual(violationsWith(PATRON_FILE, usingFile), [
    native(PATRON_FILE, 1, 'InteropServices'),
    {
      file: PATRON_FILE,
      line: 1,
      rule: 'CS-builtin',
      message: "built-in not allowed in application: System.Runtime.InteropServices (use a port: Clock, IdGenerator, the module's capability)",
    },
  ])
  assert.deepEqual(violationsWith(PATRON_FILE, memberFile('Library.Lending.Patron', '[LibraryImport("libc")] private static partial int Native();')), [native(PATRON_FILE, 5, 'LibraryImport')])
  assert.deepEqual(
    violationsWith(PATRON_FILE, memberFile('Library.Lending.Patron', '[DllImport("libc")] private static extern int system(string command);')),
    [native(PATRON_FILE, 5, 'DllImport'), native(PATRON_FILE, 5, 'extern')],
  )
  const commons = 'Library.Commons/Native.cs'
  assert.deepEqual(violationsWith(commons, memberFile('Library.Commons', 'private static extern int Native();')), [native(commons, 5, 'extern')])
})

test('#94 review Y5: the built-in rule also holds in a face, the lending root and main, not in Commons', () => {
  const root = lines(
    lendingModule('["book"] = new string[] { "BookDuplicateHoldFound" },'),
    'internal static class Log',
    '{',
    '    internal static void Write() => Console.WriteLine("x");',
    '}',
  )
  assert.deepEqual(violationsWith('Library.Lending/LendingModule.cs', root), [builtinAt('Library.Lending/LendingModule.cs', 21, 'root', 'Console')])
  const main = lines(
    'using System.Globalization;',
    'using Library.Catalogue;',
    'using Library.Commons;',
    'using Library.Lending;',
    '',
    'namespace Library;',
    '',
    'public static class LibraryMain',
    '{',
    '    internal static string? Read() => Environment.GetEnvironmentVariable("X");',
    '}',
  )
  assert.deepEqual(violationsWith('Library/Main.cs', main), [builtinAt('Library/Main.cs', 10, 'main', 'Environment')])
  const face = lines('namespace Library.Lending.Patron;', '', 'public static class PatronFace', '{', '    internal static string Read() => File.ReadAllText("x");', '}')
  assert.deepEqual(violationsWith(PATRON_FACE, face), [builtinAt(PATRON_FACE, 5, 'face', 'File')])
  assert.deepEqual(violationsWith('Library.Commons/Log.cs', memberFile('Library.Commons', 'internal static void Write() => Console.WriteLine("x");')), [])
})

test('#94 review Y6: a layer naming its own component\'s face fails, in Catalogue and in a Lending component', () => {
  const catalogue = extractTree({ ...GOOD, ...CATALOGUE_MODULE, [LAYER_FILE]: memberFile('Library.Catalogue', 'internal static CatalogueFacade? Find() => null;') })
  assert.deepEqual(catalogue.violations, [
    { file: LAYER_FILE, line: 5, rule: 'CS-layer-edge', message: 'layer references its own component\'s face: CatalogueFacade (catalogue)' },
  ])
  // A file directly in a Lending component folder is that component's face (Node's lending/patron/index.ts).
  const lending = extractTree({
    ...GOOD,
    [PATRON_FACE]: lines('namespace Library.Lending.Patron;', '', 'public static class PatronFace', '{', '}'),
    [PATRON_RULE]: lines('namespace Library.Lending.Patron;', '', 'internal static class Rule', '{', '    internal static PatronFace? Find() => null;', '}'),
  })
  assert.deepEqual(lending.violations, [
    { file: PATRON_RULE, line: 5, rule: 'CS-layer-edge', message: 'layer references its own component\'s face: PatronFace (patron)' },
  ])
})

test('#94 review Y6: a type declared in two layers fails', () => {
  const partial = lines('namespace Library.Catalogue;', '', 'internal static partial class Probe', '{', '}')
  const result = extractTree({ ...GOOD, 'Library.Catalogue/Application/Probe.cs': partial, [LAYER_FILE]: partial })
  assert.deepEqual(result.violations, [
    { file: LAYER_FILE, line: 1, rule: 'CS-layer-edge', message: 'type Probe is declared in two layers (application, domain)' },
  ])
})

test('#94 review Y7 and Y10: the nullable attributes are allowed; the rest of System.Diagnostics and the added names are not', () => {
  assert.deepEqual(violationsWith(LAYER_FILE, catalogueUsing('using System.Diagnostics.CodeAnalysis;')), [])
  assert.deepEqual(violationsWith(LAYER_FILE, catalogueUsing('using System.Diagnostics;')), [builtinAt(LAYER_FILE, 1, 'domain', 'System.Diagnostics')])
  assert.deepEqual(
    violationsWith(LAYER_FILE, memberFile('Library.Catalogue', 'internal static object Watch() => new FileSystemWatcher();')),
    [builtinAt(LAYER_FILE, 5, 'domain', 'FileSystemWatcher')],
  )
})

// D50: the C# flow log writer lives in Library/Main.cs, the one file that may name File, Directory and Path
// (Node's twin: node:fs in main.ts only, D46).
test('D50: Main.cs may name File, Directory and Path; another file type, a System.IO using and every other file stay refused', () => {
  const main = (member: string): string => lines(
    'using System.Globalization;',
    'using Library.Catalogue;',
    'using Library.Commons;',
    'using Library.Lending;',
    '',
    'namespace Library;',
    '',
    'public static class LibraryMain',
    '{',
    `    ${member}`,
    '}',
  )
  for (const member of [
    'private static void Write(string file) => File.AppendAllText(file, "x");',
    'private static void Start(string dir) { Directory.CreateDirectory(dir); File.WriteAllText(Path.Combine(dir, "a.jsonl"), ""); }',
    'private static void Write(string file) => System.IO.File.AppendAllText(file, "x");',
    'private static void Write(string file) => global::System.IO.File.AppendAllText(file, "x");',
  ]) {
    assert.deepEqual(violationsWith('Library/Main.cs', main(member)), [], member)
  }
  assert.deepEqual(
    violationsWith('Library/Main.cs', main('private static object Open(string file) => new FileStream(file, FileMode.Append);')),
    [builtinAt('Library/Main.cs', 10, 'main', 'FileStream')],
  )
  assert.deepEqual(
    violationsWith('Library/Main.cs', main('private static object Open() => System.IO.FileStream.Null;')),
    [builtinAt('Library/Main.cs', 10, 'main', 'System.IO.FileStream.Null')],
  )
  // A using directive names the namespace or the type for the whole file: refused, as before D50.
  for (const [directive, name] of [
    ['using System.IO;', 'System.IO'],
    ['using static System.IO.File;', 'System.IO.File'],
    ['using F = System.IO.File;', 'System.IO.File'],
  ]) {
    const file = lines(directive ?? '', 'using Library.Catalogue;', 'using Library.Commons;', 'using Library.Lending;', '', 'namespace Library;', '',
      'public static class LibraryMain', '{', '}')
    assert.deepEqual(violationsWith('Library/Main.cs', file), [builtinAt('Library/Main.cs', 1, 'main', name ?? '')], directive)
  }
  // Every other file keeps the rule: a layer, a face and the lending root.
  assert.deepEqual(
    violationsWith(LAYER_FILE, memberFile('Library.Catalogue', 'internal static void Write() => File.AppendAllText("x", "y");')),
    [builtinAt(LAYER_FILE, 5, 'domain', 'File')],
  )
  assert.deepEqual(
    violationsWith(PATRON_FACE, lines('namespace Library.Lending.Patron;', '', 'public static class PatronFace', '{', '    internal static string Join() => Path.Combine("a", "b");', '}')),
    [builtinAt(PATRON_FACE, 5, 'face', 'Path')],
  )
  const root = lines(
    lendingModule('["book"] = new string[] { "BookDuplicateHoldFound" },'),
    'internal static class Log',
    '{',
    '    internal static void Make() => Directory.CreateDirectory("x");',
    '}',
  )
  assert.deepEqual(violationsWith('Library.Lending/LendingModule.cs', root), [builtinAt('Library.Lending/LendingModule.cs', 21, 'root', 'Directory')])
})

// J07-4 lead review F1: Commons and the module factories have no built-in role, but D50 keeps file and
// network types out of them too (the flow log writer stays in Main.cs).
test('D50 (F1): Commons and a module factory may not name a file or network type; the thread check stays allowed', () => {
  const commons = 'Library.Commons/Probe.cs'
  const unroled = (file: string, line: number, name: string): DotnetResult['violations'][number] =>
    ({ file, line, rule: 'CS-file-types', message: `file or network type outside Library/Main.cs: ${name} (D50)` })
  assert.deepEqual(
    violationsWith(commons, memberFile('Library.Commons', 'internal static void Write() => File.AppendAllText("x", "y");')),
    [unroled(commons, 5, 'File')],
  )
  assert.deepEqual(
    violationsWith(commons, memberFile('Library.Commons', 'internal static void Write() => System.IO.File.AppendAllText("x", "y");')),
    [unroled(commons, 5, 'File')],
  )
  assert.deepEqual(
    violationsWith(commons, lines('using W = System.IO.StreamWriter;', '', 'namespace Library.Commons;')),
    [unroled(commons, 1, 'StreamWriter')],
  )
  // A module's top-level file in no component (TestAccess.cs, as the factory): no built-in role either.
  const moduleFile = 'Library.Catalogue/TestAccess.cs'
  assert.deepEqual(
    violationsWith(moduleFile, memberFile('Library.Catalogue', 'internal static object Client() => new HttpClient();')),
    [unroled(moduleFile, 5, 'HttpClient')],
  )
  assert.deepEqual(
    violationsWith(commons, memberFile('Library.Commons', 'internal static int Thread() => Environment.CurrentManagedThreadId;')),
    [],
  )
})

// The hold route uses catalogue IDs, common types and the patron command. Reading the daily sheet
// through patronprofile belongs to the later profile route.
test('P9-6: the real C# tree against the contracts', () => {
  const result = extractDotnet(path.join(repo, 'apps/dotnet/src'), contractsDir)
  assert.deepEqual(dotnetSummaryLines(result), [
    'design vs code: dotnet modules 6/6 edges built',
    'design vs code: dotnet lending-components 15/16 edges built',
    'design vs code: dotnet events 26/26 edges built',
    'design vs code: dotnet data 12/12 edges built',
  ])
  assert.deepEqual(result.components.notBuilt, [
    'patronprofile --> dailysheet',
  ])
  assert.deepEqual(result.violations, [])
})

test('D44: the HTTP participant can import the JSON namespace in its web adapter', () => {
  const probe = lines('using System.Text.Json;', 'namespace Library.Lending.PatronProfile;', 'internal class Probe {}')
  const base = 'Library.Lending/PatronProfile/'
  assert.deepEqual(violationsWith(base + 'Web/Probe.cs', probe), [])
  const other = base + 'Domain/Probe.cs'
  assert.deepEqual(violationsWith(other, probe), [builtinAt(other, 1, 'domain', 'System.Text.Json')])
})
