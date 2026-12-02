import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { gateCases } from './test-support/gate-cases.ts'
import { candidate } from './test-support/node-candidate.ts'

import * as legacyG2Layers from './fixtures/v7-legacy/g2-layers.ts'
import type { Violation } from './g1-modules.ts'

const cases = gateCases(import.meta.filename)
const test = cases.test
const checkLayers = cases.entry(legacyG2Layers.checkLayers, candidate.checkLayers)

const contractsDir = path.resolve(import.meta.dirname, '../../docs/architecture')
const fixturesDir = path.join(import.meta.dirname, 'fixtures')
const goodSrc = path.join(fixturesDir, 'good/src')

test('A: the good project has no G2 violations', () => {
  assert.deepEqual(checkLayers(goodSrc, contractsDir), [])
})

test('B: each broken fixture reports exactly one violation', () => {
  const cases: Array<{ name: string; expected: Violation }> = [
    {
      name: 'domain-imports-application',
      expected: {
        gate: 'G2',
        file: 'catalogue/domain/a.ts',
        line: 1,
        rule: 'G2-layer-edge',
        message: 'import not in layers: domain -> application (catalogue)',
      },
    },
    {
      name: 'domain-uses-fs',
      expected: {
        gate: 'G2',
        file: 'catalogue/domain/a.ts',
        line: 1,
        rule: 'G2-builtin',
        message: 'built-in not allowed in domain: node:fs',
      },
    },
    {
      name: 'infrastructure-value-sqlite',
      expected: {
        gate: 'G2',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G2-builtin',
        message: 'node:sqlite only as import type in infrastructure',
      },
    },
    {
      name: 'application-uses-http',
      expected: {
        gate: 'G2',
        file: 'lending/patronprofile/application/a.ts',
        line: 1,
        rule: 'G2-builtin',
        message: 'built-in not allowed in application: node:http',
      },
    },
    {
      name: 'layer-imports-own-face',
      expected: {
        gate: 'G2',
        file: 'lending/patron/domain/a.ts',
        line: 1,
        rule: 'G2-own-face',
        message: 'layer imports its own index.ts: lending/patron/index.ts',
      },
    },
    {
      // D46: line 1 imports node:fs, which main.ts may; line 2 any other built-in, which it may not.
      name: 'main-uses-builtin',
      expected: {
        gate: 'G2',
        file: 'main.ts',
        line: 2,
        rule: 'G2-builtin',
        message: 'built-in not allowed in main: node:child_process',
      },
    },
    {
      name: 'commons-uses-fs',
      expected: {
        gate: 'G2',
        file: 'commons/a.ts',
        line: 1,
        rule: 'G2-builtin',
        message: 'built-in not allowed in commons: node:fs',
      },
    },
    {
      name: 'infrastructure-imports-web',
      expected: {
        gate: 'G2',
        file: 'lending/patronprofile/infrastructure/a.ts',
        line: 1,
        rule: 'G2-layer-edge',
        message: 'import not in layers: infrastructure -> web (patronprofile)',
      },
    },
    {
      name: 'infrastructure-uses-fs',
      expected: {
        gate: 'G2',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G2-builtin',
        message: 'built-in not allowed in infrastructure: node:fs',
      },
    },
    {
      name: 'database-reexports-sqlite',
      expected: {
        gate: 'G2',
        file: 'lending/database.ts',
        line: 1,
        rule: 'G2-builtin',
        message: 'database.ts may not re-export node:sqlite',
      },
    },
  ]

  assert.deepEqual(
    readdirSync(path.join(fixturesDir, 'g2')).sort(),
    cases.map((fixture) => fixture.name).sort(),
  )

  for (const fixture of cases) {
    const srcDir = path.join(fixturesDir, 'g2', fixture.name, 'src')
    assert.deepEqual(
      checkLayers(srcDir, contractsDir),
      [fixture.expected],
      fixture.name,
    )
  }
})

test('C: a missing src directory returns no violations', () => {
  const srcDir = path.join(fixturesDir, 'g2/does-not-exist/src')
  assert.deepEqual(checkLayers(srcDir, contractsDir), [])
})

cases.verifyInventory()
