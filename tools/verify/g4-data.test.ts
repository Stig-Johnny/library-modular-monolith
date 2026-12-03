import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { checkData } from './g4-data.ts'
import { checkOwnedStatement } from './engine/sql-statement.ts'
import type { Violation } from './gate.ts'

const contractsDir = path.resolve(import.meta.dirname, '../../docs/architecture')
const fixturesDir = path.join(import.meta.dirname, 'fixtures')
const goodSrc = path.join(fixturesDir, 'good/src')

test('A: the good project has no G4 violations', () => {
  assert.deepEqual(checkData(goodSrc, contractsDir), [])
})

test('B: each broken fixture reports exactly one violation', () => {
  const cases: Array<{ name: string; expected: Violation }> = [
    // Review addition: a factory owns its own module's tables, not another module's.
    {
      name: 'factory-other-module-table',
      expected: {
        gate: 'G4',
        file: 'lending/database.ts',
        line: 1,
        rule: 'G4-table-owner',
        message: 'table of another owner: catalogue_book (owned by catalogue)',
      },
    },
    // Re-review additions: concatenated factory SQL; a template tagged by anything but sql.
    {
      name: 'factory-concat-exec',
      expected: { gate: 'G4', file: 'lending/database.ts', line: 1, rule: 'G4-factory-call', message: '.prepare argument must be a string literal' },
    },
    {
      name: 'other-tag-typed',
      expected: { gate: 'G4', file: 'lending/book/infrastructure/a.ts', line: 1, rule: 'G4-sql-tag', message: 'tagged template other than db.sql`...` not allowed' },
    },
    {
      name: 'other-tag',
      expected: { gate: 'G4', file: 'lending/book/infrastructure/a.ts', line: 1, rule: 'G4-sql-tag', message: 'tagged template other than db.sql`...` not allowed' },
    },
    {
      name: 'attach',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G4-sql-unreadable',
        message: 'SQL G4 cannot analyse (ATTACH)',
      },
    },
    {
      name: 'comment',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G4-sql-unreadable',
        message: 'SQL G4 cannot analyse (comment)',
      },
    },
    {
      name: 'comma-from',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G4-table-owner',
        message: 'table of another owner: patron_holds (owned by patron)',
      },
    },
    {
      name: 'drop-table',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G4-sql-unreadable',
        message: 'SQL G4 cannot analyse (statement)',
      },
    },
    {
      name: 'dynamic-table',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G4-sql-unreadable',
        message: 'SQL G4 cannot analyse (dynamic identifier)',
      },
    },
    {
      name: 'exec-outside-factory',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G4-factory-call',
        message: '.exec( outside the database factory',
      },
    },
    {
      name: 'other-owner-table',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G4-table-owner',
        message: 'table of another owner: patrons (owned by patron)',
      },
    },
    {
      name: 'quoted-identifier',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G4-sql-unreadable',
        message: 'SQL G4 cannot analyse (quoted identifier)',
      },
    },
    {
      name: 'sql-in-commons',
      expected: {
        gate: 'G4',
        file: 'commons/index.ts',
        line: 1,
        rule: 'G4-factory-call',
        message: 'sql template outside an owner',
      },
    },
    {
      name: 'subquery-other-owner',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 2,
        rule: 'G4-table-owner',
        message: 'table of another owner: dailysheet_holds (owned by dailysheet)',
      },
    },
    {
      name: 'two-statements',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G4-sql-unreadable',
        message: 'SQL G4 cannot analyse (more than one statement)',
      },
    },
    {
      name: 'unknown-table',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G4-table-owner',
        message: 'table not in data: loans',
      },
    },
    // Review additions: the tag shape, factory calls, CTE shadowing, and the SQL backstop.
    {
      name: 'typed-tag',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G4-sql-tag',
        message: 'sql tag must be written db.sql`...` (no type arguments, alias or brackets)',
      },
    },
    {
      name: 'alias-tag',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G4-sql-tag',
        message: 'sql tag must be written db.sql`...` (no type arguments, alias or brackets)',
      },
    },
    {
      name: 'quoted-table',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G4-table-owner',
        message: 'table of another owner: patrons (owned by patron)',
      },
    },
    {
      name: 'join-comma',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G4-table-owner',
        message: 'table of another owner: patrons (owned by patron)',
      },
    },
    {
      name: 'in-table',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G4-table-owner',
        message: 'table of another owner: patrons (owned by patron)',
      },
    },
    {
      name: 'cte-shadow',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G4-table-owner',
        message: 'CTE may not shadow a table: books',
      },
    },
    {
      name: 'backslash',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G4-sql-unreadable',
        message: 'SQL G4 cannot analyse (backslash)',
      },
    },
    {
      name: 'load-extension',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G4-sql-unreadable',
        message: 'SQL G4 cannot analyse (load_extension)',
      },
    },
    {
      name: 'pragma',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G4-sql-unreadable',
        message: 'SQL G4 cannot analyse (PRAGMA)',
      },
    },
    {
      name: 'factory-attach',
      expected: {
        gate: 'G4',
        file: 'lending/database.ts',
        line: 1,
        rule: 'G4-sql-unreadable',
        message: 'SQL G4 cannot analyse (ATTACH)',
      },
    },
    // J06: only `(checkedSql: string) => d.prepare(checkedSql)` is allowed; these near misses fail.
    {
      name: 'factory-checked-exec',
      expected: { gate: 'G4', file: 'lending/database.ts', line: 1, rule: 'G4-factory-call', message: '.exec argument must be a string literal' },
    },
    {
      name: 'factory-checked-concat',
      expected: { gate: 'G4', file: 'lending/database.ts', line: 1, rule: 'G4-factory-call', message: '.prepare argument must be a string literal' },
    },
    {
      name: 'factory-checked-renamed',
      expected: { gate: 'G4', file: 'lending/database.ts', line: 1, rule: 'G4-factory-call', message: '.prepare argument must be a string literal' },
    },
    // J06: only .exec of exactly 'BEGIN IMMEDIATE', 'COMMIT' or 'ROLLBACK' is a transaction control.
    {
      name: 'factory-begin-deferred',
      expected: { gate: 'G4', file: 'lending/database.ts', line: 1, rule: 'G4-sql-unreadable', message: 'SQL G4 cannot analyse (statement)' },
    },
    {
      name: 'factory-prepare-commit',
      expected: { gate: 'G4', file: 'lending/database.ts', line: 1, rule: 'G4-sql-unreadable', message: 'SQL G4 cannot analyse (statement)' },
    },
    {
      name: 'factory-dynamic-exec',
      expected: {
        gate: 'G4',
        file: 'lending/database.ts',
        line: 1,
        rule: 'G4-factory-call',
        message: '.exec argument must be a string literal',
      },
    },
    {
      name: 'optional-call-exec',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G4-factory-call',
        message: '.exec( outside the database factory',
      },
    },
    {
      name: 'sql-in-main',
      expected: {
        gate: 'G4',
        file: 'main.ts',
        line: 1,
        rule: 'G4-factory-call',
        message: 'sql template outside an owner',
      },
    },
  ]

  assert.deepEqual(
    readdirSync(path.join(fixturesDir, 'g4')).sort(),
    cases.map((fixture) => fixture.name).sort(),
  )

  for (const fixture of cases) {
    const srcDir = path.join(fixturesDir, 'g4', fixture.name, 'src')
    assert.deepEqual(checkData(srcDir, contractsDir), [fixture.expected], fixture.name)
  }
})

test('C: a missing src directory returns no violations', () => {
  const srcDir = path.join(fixturesDir, 'g4/does-not-exist/src')
  assert.deepEqual(checkData(srcDir, contractsDir), [])
})

test('a numeric exponent is part of the number and a dollar sign is part of the table name', () => {
  const violations: Violation[] = []
  const owners = new Map([['e2', 'metrics'], ['shelf$2', 'catalogue']])
  checkOwnedStatement('SELECT 1.e2 FROM shelf$2', 'book', 'query.ts', 1, new Set(), owners, violations, 'data.md')
  assert.deepEqual(violations, [{
    gate: 'G4', rule: 'G4-table-owner', file: 'query.ts', line: 1,
    message: 'table of another owner: shelf$2 (owned by catalogue)',
  }])
})
