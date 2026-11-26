import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { checkData } from './g4-data.ts'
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
        message: 'table of another owner: catalogue_book (owned by catalogue)',
      },
    },
    {
      name: 'attach',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        message: 'SQL G4 cannot analyse (ATTACH)',
      },
    },
    {
      name: 'comment',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        message: 'SQL G4 cannot analyse (comment)',
      },
    },
    {
      name: 'comma-from',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        message: 'table of another owner: patron_holds (owned by patron)',
      },
    },
    {
      name: 'drop-table',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        message: 'SQL G4 cannot analyse (statement)',
      },
    },
    {
      name: 'dynamic-table',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        message: 'SQL G4 cannot analyse (dynamic identifier)',
      },
    },
    {
      name: 'exec-outside-factory',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        message: '.exec( outside the database factory',
      },
    },
    {
      name: 'other-owner-table',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        message: 'table of another owner: patrons (owned by patron)',
      },
    },
    {
      name: 'quoted-identifier',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        message: 'SQL G4 cannot analyse (quoted identifier)',
      },
    },
    {
      name: 'sql-in-commons',
      expected: {
        gate: 'G4',
        file: 'commons/index.ts',
        line: 1,
        message: 'sql template outside an owner',
      },
    },
    {
      name: 'subquery-other-owner',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 2,
        message: 'table of another owner: dailysheet_holds (owned by dailysheet)',
      },
    },
    {
      name: 'two-statements',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        message: 'SQL G4 cannot analyse (more than one statement)',
      },
    },
    {
      name: 'unknown-table',
      expected: {
        gate: 'G4',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        message: 'table not in data: loans',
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
