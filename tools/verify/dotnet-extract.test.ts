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
  'Library.Commons/Ports.cs': lines('namespace Library.Commons;', '', 'public sealed class Clock', '{', '}'),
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
    'internal sealed record LendingBook(PatronId By);',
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
    { file: 'Library.Catalogue/Application/Lend.cs', line: 1, message: 'module edge not in modules: catalogue --> lending' },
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
    { file: 'Library.Lending/Patron/Application/Hold.cs', line: 1, message: 'component edge not in lending-components: patron --> book' },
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
    { file: 'Library.Lending/Patron/Application/Hold.cs', line: 5, message: 'component edge not in lending-components: patron --> book' },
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
    { file: 'Library.Lending/Patron/Infrastructure/Patrons.cs', line: 5, message: 'component edge not in lending-components: patron --> root' },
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
      message: 'namespace Library.Catalogue.Domain does not match the file\'s place: Library.Catalogue/Domain/Isbn.cs is in namespace Library.Catalogue',
    },
  ])
})

test('P9-6: a file without a namespace may not declare a type', () => {
  const result = extractTree({ ...GOOD, 'Library.Lending/Loose.cs': lines('public sealed class Loose', '{', '}') })
  assert.deepEqual(result.violations, [
    { file: 'Library.Lending/Loose.cs', line: 1, message: 'a file that declares a type declares its namespace' },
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
    { file: 'Library.Catalogue/Application/Ghost.cs', line: 2, message: 'unknown namespace or type: Library.Commons.Ghosts' },
  ])
})

test('P9-6: a project directory the extractor does not know fails', () => {
  const result = extractTree({ ...GOOD, 'Library.Extras/Extra.cs': lines('namespace Library.Extras;', '', 'public sealed class Extra', '{', '}') })
  assert.deepEqual(result.violations, [
    { file: 'Library.Extras', line: 1, message: 'unknown project (projects: Library, Library.Commons, Library.Catalogue, Library.Lending)' },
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
    { file: 'Library.Lending/LendingModule.cs', line: 10, message: 'event edge not in events: book --> BookReturned' },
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
    { file: 'Library.Lending/LendingDatabase.cs', line: 11, message: 'table not in data: lending --> lending_cache' },
  ])
})

test('P9-6: an owner list naming a table never created fails, and so does one that is not literal', () => {
  const missing = extractTree({ ...GOOD, 'Library.Lending/LendingDatabase.cs': lendingDatabase('', '"books", "patrons"') })
  assert.deepEqual(missing.violations, [
    { file: 'Library.Lending/LendingDatabase.cs', line: 14, message: 'owner list names a table never created: patrons' },
  ])
  const computed = extractTree({ ...GOOD, 'Library.Lending/LendingDatabase.cs': lendingDatabase('', '"books", Name') })
  assert.deepEqual(computed.violations, [
    { file: 'Library.Lending/LendingDatabase.cs', line: 9, message: 'table not in data: lending --> books' },
    {
      file: 'Library.Lending/LendingDatabase.cs',
      line: 12,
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
    { file: 'Library.Lending/LendingModule.cs', line: 1, message: 'module edge not in modules: lending --> main' },
    { file: 'Library.Lending/LendingModule.cs', line: 1, message: 'component edge not in lending-components: root --> main' },
  ])
})

test('P9-6/S-10: Tables.All must list exactly the data contract\'s tables, as a literal', () => {
  const short = extractTree({ ...GOOD, 'Library.Commons/Tables.cs': tableList([...DATA_TABLES.slice(1), 'lending_cache']) })
  assert.deepEqual(short.violations, [
    { file: 'Library.Commons/Tables.cs', line: 1, message: 'Tables.All lacks a table of data: catalogue_book' },
    { file: 'Library.Commons/Tables.cs', line: 18, message: 'Tables.All lists a table not in data: lending_cache' },
  ])
  const computed = extractTree({ ...GOOD, 'Library.Commons/Tables.cs': tableList(DATA_TABLES).replace('"books"', 'Books') })
  assert.deepEqual(computed.violations, [
    { file: 'Library.Commons/Tables.cs', line: 1, message: 'Tables.All is not a literal list: All { get; } = new[] { "<table>", ... }' },
  ])
  const withoutList = Object.fromEntries(Object.entries(GOOD).filter(([file]) => file !== 'Library.Commons/Tables.cs'))
  assert.deepEqual(extractTree(withoutList).violations, [
    { file: 'Library.Commons/Tables.cs', line: 1, message: 'Tables.All is missing (S-10)' },
  ])
})

// The real tree today: the root's references to Commons and Catalogue are D40's allowance, so
// lending-components reads as Node's 11/16.
test('P9-6: the real C# tree against the contracts', () => {
  const result = extractDotnet(path.join(repo, 'apps/dotnet/src'), contractsDir)
  assert.deepEqual(dotnetSummaryLines(result), [
    'design vs code: dotnet modules 6/6 edges built',
    'design vs code: dotnet lending-components 11/16 edges built',
    'design vs code: dotnet events 26/26 edges built',
    'design vs code: dotnet data 12/12 edges built',
  ])
  assert.deepEqual(result.components.notBuilt, [
    'patronprofile --> catalogue',
    'patronprofile --> commons',
    'patronprofile --> dailysheet',
    'patronprofile --> patron',
    'root --> patronprofile',
  ])
  assert.deepEqual(result.violations, [])
})
