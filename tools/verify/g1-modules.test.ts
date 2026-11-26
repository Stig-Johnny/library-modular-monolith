import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { checkModules, type Violation } from './g1-modules.ts'
import { locate, relativeName, type Location } from './layout.ts'

const contractsDir = path.resolve(import.meta.dirname, '../../docs/architecture')
const fixturesDir = path.join(import.meta.dirname, 'fixtures')
const goodSrc = path.join(fixturesDir, 'good/src')

test('A: locate follows the source layout table', () => {
  const rows: Array<[string, Location]> = [
    ['main.ts', { module: 'main', component: null, layer: null, role: 'main' }],
    [
      'commons/bus.ts',
      { module: 'commons', component: null, layer: null, role: 'commons' },
    ],
    [
      'catalogue/index.ts',
      {
        module: 'catalogue',
        component: 'catalogue',
        layer: null,
        role: 'face',
      },
    ],
    [
      'catalogue/domain/book.ts',
      {
        module: 'catalogue',
        component: 'catalogue',
        layer: 'domain',
        role: 'layer',
      },
    ],
    [
      'catalogue/database.ts',
      {
        module: 'catalogue',
        component: null,
        layer: null,
        role: 'factory',
      },
    ],
    [
      'lending/index.ts',
      { module: 'lending', component: 'root', layer: null, role: 'root' },
    ],
    [
      'lending/database.ts',
      {
        module: 'lending',
        component: null,
        layer: null,
        role: 'factory',
      },
    ],
    [
      'lending/patron/index.ts',
      {
        module: 'lending',
        component: 'patron',
        layer: null,
        role: 'face',
      },
    ],
    [
      'lending/book/infrastructure/find-available-book.ts',
      {
        module: 'lending',
        component: 'book',
        layer: 'infrastructure',
        role: 'layer',
      },
    ],
  ]

  for (const [relative, expected] of rows) {
    assert.deepEqual(locate(path.join(goodSrc, relative), goodSrc), expected, relative)
  }

  for (const relative of [
    'catalogue/foo.ts',
    'lending/unknown/x.ts',
    'catalogue/ui/x.ts',
  ]) {
    assert.equal(locate(path.join(goodSrc, relative), goodSrc), null, relative)
  }
})

test('A: relativeName always uses forward slashes', () => {
  assert.equal(relativeName(path.join(goodSrc, 'lending/book/index.ts'), goodSrc), 'lending/book/index.ts')
})

test('B: the good project has no G1 violations', () => {
  assert.deepEqual(checkModules(goodSrc, contractsDir), [])
})

test('C: each broken fixture reports exactly one violation', () => {
  const cases: Array<{ name: string; expected: Violation }> = [
    {
      name: 'catalogue-imports-lending',
      expected: {
        gate: 'G1',
        file: 'catalogue/index.ts',
        line: 1,
        message: 'import not in modules: catalogue -> lending',
      },
    },
    {
      name: 'past-index',
      expected: {
        gate: 'G1',
        file: 'lending/patron/domain/patron.ts',
        line: 1,
        message: 'import past index.ts: catalogue/domain/book.ts',
      },
    },
    {
      name: 'patron-imports-book',
      expected: {
        gate: 'G1',
        file: 'lending/patron/application/a.ts',
        line: 1,
        message: 'import not in lending-components: patron -> book',
      },
    },
    {
      name: 'foreign-database',
      expected: {
        gate: 'G1',
        file: 'lending/book/infrastructure/b.ts',
        line: 1,
        message: 'database.ts of another module: catalogue/database.ts',
      },
    },
    {
      name: 'cycle',
      expected: {
        gate: 'G1',
        file: 'catalogue/domain/a.ts',
        line: 1,
        message: 'value-import cycle: catalogue/domain/a.ts, catalogue/domain/b.ts',
      },
    },
    {
      name: 'outside-layout',
      expected: {
        gate: 'G1',
        file: 'util.ts',
        line: 1,
        message: 'file outside the source layout',
      },
    },
    {
      name: 'package-import',
      expected: {
        gate: 'G1',
        file: 'catalogue/domain/a.ts',
        line: 1,
        message: 'package import not allowed: lodash',
      },
    },
    // Review additions: type-only imports count for G1; commons imports nothing.
    {
      name: 'type-only-import',
      expected: {
        gate: 'G1',
        file: 'catalogue/index.ts',
        line: 1,
        message: 'import not in modules: catalogue -> lending',
      },
    },
    {
      name: 'commons-imports-catalogue',
      expected: {
        gate: 'G1',
        file: 'commons/index.ts',
        line: 1,
        message: 'import not in modules: commons -> catalogue',
      },
    },
  ]

  // Review addition: every fixture directory is in the table, and only those.
  assert.deepEqual(
    readdirSync(path.join(fixturesDir, 'g1')).sort(),
    cases.map((fixture) => fixture.name).sort(),
  )

  for (const fixture of cases) {
    const srcDir = path.join(fixturesDir, 'g1', fixture.name, 'src')
    assert.deepEqual(
      checkModules(srcDir, contractsDir),
      [fixture.expected],
      fixture.name,
    )
  }
})

test('D: a missing src directory returns no violations', () => {
  const srcDir = path.join(fixturesDir, 'g1/does-not-exist/src')
  assert.deepEqual(checkModules(srcDir, contractsDir), [])
})
