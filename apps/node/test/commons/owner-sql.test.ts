import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createOwnerSql,
  SqlCapabilityError,
  type OwnerSql,
  type Statement,
} from '../../src/commons/index.ts'
import { createSqliteTestDatabase } from '../support/sqlite.ts'

const OWN_TABLES = ['owner_books']
const ALL_TABLES = ['owner_books', 'other_table']

function makeCapability(): OwnerSql {
  const runtime = createSqliteTestDatabase()
  runtime.db.exec(
    'CREATE TABLE owner_books (id TEXT PRIMARY KEY, title TEXT NOT NULL)',
  )
  return createOwnerSql({
    owner: 'book',
    ownTables: OWN_TABLES,
    allTables: ALL_TABLES,
    prepareChecked: (checkedSql: string): Statement =>
      runtime.db.prepare(checkedSql) as unknown as Statement,
  })
}

function rejects(run: () => unknown, pattern: RegExp): void {
  assert.throws(run, (error: unknown) => {
    return error instanceof SqlCapabilityError && pattern.test(error.message)
  })
}

test('owner INSERT and SELECT run and return changes and rows', () => {
  const capability = makeCapability()

  const inserted = capability.sql`INSERT INTO owner_books (id, title) VALUES (${'book-1'}, ${'Dune'})`
  assert.deepEqual(inserted.rows, [])
  assert.equal(inserted.changes, 1)

  const selected = capability.sql`SELECT id, title FROM owner_books WHERE id = ${'book-1'}`
  assert.equal(selected.changes, 0)
  assert.equal(selected.rows.length, 1)
  const selectedRow = selected.rows[0]
  assert.ok(selectedRow !== undefined)
  assert.equal(selectedRow.id, 'book-1')
  assert.equal(selectedRow.title, 'Dune')
})

test('values are bound, not spliced into the statement text', () => {
  const capability = makeCapability()
  const value = "x' OR 1=1 --"

  capability.sql`INSERT INTO owner_books (id, title) VALUES (${'book-2'}, ${value})`
  const selected = capability.sql`SELECT title FROM owner_books WHERE id = ${'book-2'}`
  const boundRow = selected.rows[0]
  assert.ok(boundRow !== undefined)
  assert.equal(boundRow.title, value)

  const counted = capability.sql`SELECT COUNT(*) AS total FROM owner_books`
  const countedRow = counted.rows[0]
  assert.ok(countedRow !== undefined)
  assert.equal(Number(countedRow.total), 1)
})

test('a WITH statement is allowed and its name does not need to be a table', () => {
  const capability = makeCapability()
  capability.sql`INSERT INTO owner_books (id, title) VALUES (${'book-3'}, ${'Emma'})`

  const selected = capability.sql`WITH recent AS (SELECT id, title FROM owner_books) SELECT id FROM recent`

  assert.equal(selected.rows.length, 1)
  const withRow = selected.rows[0]
  assert.ok(withRow !== undefined)
  assert.equal(withRow.id, 'book-3')
})

test('the capability refuses ATTACH', () => {
  const capability = makeCapability()
  rejects(() => capability.sql`ATTACH DATABASE ${'file.db'} AS other`, /ATTACH/)
})

test('the capability refuses DETACH', () => {
  const capability = makeCapability()
  rejects(() => capability.sql`DETACH DATABASE ${'other'}`, /DETACH/)
})

test('the capability refuses PRAGMA', () => {
  const capability = makeCapability()
  rejects(() => capability.sql`PRAGMA table_info(owner_books)`, /PRAGMA/)
})

test('the capability refuses load_extension', () => {
  const capability = makeCapability()
  rejects(() => capability.sql`SELECT load_extension(${'x'})`, /load_extension/)
})

test('the capability refuses two statements', () => {
  const capability = makeCapability()
  rejects(() => capability.sql`SELECT 1; SELECT 2`, /semicolon/)
})

test('the capability refuses a trailing semicolon', () => {
  const capability = makeCapability()
  rejects(() => capability.sql`SELECT 1;`, /semicolon/)
})

test('the capability refuses a quoted identifier', () => {
  const capability = makeCapability()
  rejects(
    () => capability.sql`SELECT "id" FROM owner_books`,
    /quoted identifier/,
  )
})

test('the capability refuses a comment', () => {
  const capability = makeCapability()
  rejects(
    () => capability.sql`SELECT id FROM owner_books -- trailing`,
    /comment/,
  )
})

test('the capability refuses a backslash', () => {
  const capability = makeCapability()
  rejects(() => capability.sql`SELECT 'a\\b'`, /backslash/)
})

test("the capability refuses another owner's table", () => {
  const capability = makeCapability()
  rejects(() => capability.sql`SELECT * FROM other_table`, /table not owned by book: other_table/)
})

test('the capability refuses a sqlite_ table', () => {
  const capability = makeCapability()
  rejects(() => capability.sql`SELECT * FROM sqlite_master`, /table not owned by book: sqlite_master/)
})

test('the capability refuses a WITH name that shadows a table', () => {
  const capability = makeCapability()
  rejects(
    () => capability.sql`WITH owner_books AS (SELECT 1 AS id) SELECT id FROM owner_books`,
    /WITH name shadows a table: owner_books/,
  )
})

test('the capability refuses a statement that does not start with an allowed word', () => {
  const capability = makeCapability()
  rejects(() => capability.sql`DROP TABLE owner_books`, /must start with SELECT/)
})

// Lead review: SQLite reads a single-quoted string in a table position as the table itself.
test("the capability refuses another owner's table written as a string literal", () => {
  const capability = makeCapability()
  rejects(() => capability.sql`SELECT * FROM 'other_table'`, /table not owned by book: other_table/)
  rejects(() => capability.sql`SELECT * FROM 'sqlite_schema'`, /table not owned by book: sqlite_schema/)
})

// Lead review: table-valued pragma functions read the schema.
test('the capability refuses a pragma table-valued function', () => {
  const capability = makeCapability()
  rejects(() => capability.sql`SELECT name FROM pragma_table_list`, /PRAGMA/)
})

// Lead review: values enter only through ${}.
test('the capability refuses parameters written in the text', () => {
  const capability = makeCapability()
  rejects(() => capability.sql`SELECT id FROM owner_books WHERE id = :x`, /values only through/)
  rejects(() => capability.sql`SELECT id FROM owner_books WHERE id = @x`, /values only through/)
  rejects(() => capability.sql`SELECT id FROM owner_books WHERE id = $x`, /values only through/)
  rejects(() => capability.sql`SELECT id FROM owner_books WHERE id = ?`, /values only through/)
})

// Lead review: an array built at run time is not a template object.
test('the capability refuses a call that is not a tagged template', () => {
  const capability = makeCapability()
  const built = ['SELECT id FROM owner_books'] as unknown as TemplateStringsArray
  rejects(() => capability.sql(built), /tagged template/)
})

// Second security review: every table position must name the owner's table or a WITH name.
test('the capability refuses unknown names and functions in table positions', () => {
  const capability = makeCapability()
  rejects(() => capability.sql`SELECT name FROM dbstat`, /dbstat/)
  rejects(() => capability.sql`SELECT id FROM owner_books, dbstat`, /dbstat/)
  rejects(() => capability.sql`SELECT id FROM owner_books JOIN dbstat ON 1 = 1`, /dbstat/)
  rejects(
    () => capability.sql`SELECT b.id FROM owner_books b JOIN owner_books c ON b.id = c.id, dbstat`,
    /dbstat/,
  )
  rejects(() => capability.sql`SELECT id FROM owner_books WHERE id IN other_table`, /table not owned by book: other_table/)
  rejects(() => capability.sql`SELECT id FROM (SELECT name AS id FROM dbstat)`, /dbstat/)
  rejects(() => capability.sql`SELECT value FROM json_each(${'[1]'})`, /table-valued function not allowed: json_each/)
  rejects(() => capability.sql`SELECT id FROM main.owner_books`, /schema-qualified name not allowed: main/)
  rejects(() => capability.sql`INSERT INTO dbstat (name) VALUES (${'x'})`, /dbstat/)
})

test('the capability still runs the owner table in every table position', () => {
  const capability = makeCapability()
  capability.sql`INSERT INTO owner_books (id, title) VALUES (${'b1'}, ${'Dune'})`
  const joined = capability.sql`SELECT b.id FROM owner_books b JOIN owner_books c ON b.id = c.id`
  assert.equal(joined.rows.length, 1)
  const nested = capability.sql`SELECT id FROM (SELECT id FROM owner_books) WHERE id IN (SELECT id FROM owner_books)`
  assert.equal(nested.rows.length, 1)
  const updated = capability.sql`UPDATE owner_books SET title = ${'Dune II'} WHERE id = ${'b1'}`
  assert.equal(updated.changes, 1)
})

// Second security review: INSERT OR ROLLBACK would end the caller's transaction.
test('the capability refuses ROLLBACK in a statement', () => {
  const capability = makeCapability()
  rejects(() => capability.sql`INSERT OR ROLLBACK INTO owner_books (id, title) VALUES (${'b'}, ${'t'})`, /ROLLBACK/)
  rejects(() => capability.sql`UPDATE OR ROLLBACK owner_books SET title = ${'t'}`, /ROLLBACK/)
})

// Second security review: other parameter forms and a digit right after a value.
test('the capability refuses other parameter forms', () => {
  const capability = makeCapability()
  rejects(() => capability.sql`SELECT id FROM owner_books WHERE id = #x`, /values only through/)
  rejects(() => capability.sql`SELECT id FROM owner_books WHERE id = ${'a'}1`, /digit right after a value/)
  rejects(() => capability.sql`SELECT id FROM owner_books WHERE id = :é`, /values only through/)
  rejects(() => capability.sql`SELECT é FROM owner_books`, /outside ASCII/)
})

// Third security review: grouping parentheses, WINDOW as an alias, and the backstop words.
test('the capability refuses tables hidden in grouping parentheses or after a WINDOW alias', () => {
  const capability = makeCapability()
  for (const run of [
    () => capability.sql`SELECT name FROM (other_table)`,
    () => capability.sql`SELECT id FROM ((other_table))`,
    () => capability.sql`SELECT id FROM (owner_books b, other_table)`,
    () => capability.sql`SELECT id FROM owner_books JOIN (other_table) ON 1 = 1`,
    () => capability.sql`SELECT id FROM owner_books, (other_table)`,
    () => capability.sql`SELECT id FROM ('other_table')`,
    () => capability.sql`SELECT id FROM owner_books window, other_table`,
    () => capability.sql`SELECT id FROM owner_books AS window, other_table`,
  ]) {
    rejects(run, /table not owned by book: other_table/)
  }
  rejects(() => capability.sql`SELECT name FROM (dbstat)`, /dbstat/)
  rejects(() => capability.sql`SELECT ${'x'} IN (SELECT 1 FROM bytecode)`, /bytecode/)
})

// Third security review: ordinary owner SQL that must keep working.
test('the capability runs an upsert, IS DISTINCT FROM, a materialized WITH and a window clause', () => {
  const capability = makeCapability()
  capability.sql`INSERT INTO owner_books (id, title) VALUES (${'b1'}, ${'Dune'})`
  const upsert = capability.sql`INSERT INTO owner_books (id, title) VALUES (${'b1'}, ${'Dune II'}) ON CONFLICT (id) DO UPDATE SET title = excluded.title`
  assert.equal(upsert.changes, 1)
  const distinct = capability.sql`SELECT id FROM owner_books WHERE title IS NOT DISTINCT FROM ${'Dune II'}`
  assert.equal(distinct.rows.length, 1)
  const materialized = capability.sql`WITH c AS MATERIALIZED (SELECT id FROM owner_books) SELECT id FROM c`
  assert.equal(materialized.rows.length, 1)
  const windowed = capability.sql`SELECT id, row_number() OVER w AS n FROM owner_books WINDOW w AS (ORDER BY id)`
  assert.equal(windowed.rows.length, 1)
  const grouped = capability.sql`SELECT b.id FROM (owner_books b)`
  assert.equal(grouped.rows.length, 1)
})

// Fourth security review: names in neither list, so only the table-position check can refuse
// them (other_table is also refused by the later all-tables backstop, which would hide a revert).
test('table positions refuse a name in no list, in every grouped or aliased shape', () => {
  const capability = makeCapability()
  for (const run of [
    () => capability.sql`SELECT id FROM (unlisted)`,
    () => capability.sql`SELECT id FROM ((unlisted))`,
    () => capability.sql`SELECT id FROM (owner_books b, unlisted)`,
    () => capability.sql`SELECT id FROM owner_books JOIN (unlisted) ON 1 = 1`,
    () => capability.sql`SELECT id FROM owner_books, (unlisted)`,
    () => capability.sql`SELECT id FROM ('unlisted')`,
    () => capability.sql`SELECT id FROM owner_books window, unlisted`,
    () => capability.sql`SELECT id FROM owner_books AS window, unlisted`,
  ]) {
    rejects(run, /table not owned by book: unlisted/)
  }
})

// Fourth security review: SQLite writes the real table when a WITH name is a write target.
test('a WITH name is never accepted as a write target', () => {
  const capability = makeCapability()
  rejects(() => capability.sql`WITH unlisted AS (SELECT 1) DELETE FROM unlisted`, /table not owned by book: unlisted/)
  rejects(() => capability.sql`WITH unlisted AS (SELECT 1) UPDATE unlisted SET id = ${'x'}`, /table not owned by book: unlisted/)
  rejects(
    () => capability.sql`WITH unlisted AS (SELECT 1 AS id) INSERT INTO unlisted SELECT id FROM unlisted`,
    /table not owned by book: unlisted/,
  )
  const read = capability.sql`WITH c AS (SELECT id FROM owner_books) SELECT id FROM c`
  assert.equal(read.rows.length, 0)
})

// Security round 4, T1: the conflict-clause forms write the real table too (checked in SQLite).
test('a WITH name is not a write target in the OR and REPLACE forms either', () => {
  const capability = makeCapability()
  rejects(
    () => capability.sql`WITH unlisted AS (SELECT 1) UPDATE OR IGNORE unlisted SET id = ${'x'}`,
    /table not owned by book: unlisted/,
  )
  rejects(
    () => capability.sql`WITH unlisted AS (SELECT 1 AS id) REPLACE INTO unlisted SELECT id FROM unlisted`,
    /table not owned by book: unlisted/,
  )
  rejects(
    () => capability.sql`WITH unlisted AS (SELECT 1 AS id) INSERT OR REPLACE INTO unlisted SELECT id FROM unlisted`,
    /table not owned by book: unlisted/,
  )
})

test('the capability refuses control characters, inside strings too', () => {
  const capability = makeCapability()
  rejects(() => capability.sql`SELECT 1\u007f`, /control character/)
  rejects(() => capability.sql`SELECT 'a\u0000'`, /control character/)
})

test('the capability refuses connection counters', () => {
  const capability = makeCapability()
  rejects(() => capability.sql`SELECT changes()`, /connection counter/)
  rejects(() => capability.sql`SELECT TOTAL_CHANGES()`, /connection counter/)
  rejects(() => capability.sql`SELECT last_insert_rowid()`, /connection counter/)
  assert.equal(capability.sql`SELECT 1 AS changes`.rows[0]?.changes, 1)
})
