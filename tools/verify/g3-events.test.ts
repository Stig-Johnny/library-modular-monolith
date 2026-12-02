import assert from 'node:assert/strict'
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { gateCases } from './test-support/gate-cases.ts'
import { candidate } from './test-support/node-candidate.ts'

import * as legacyG3Events from './fixtures/v7-legacy/g3-events.ts'
import type { Violation } from './g1-modules.ts'

const cases = gateCases(import.meta.filename)
const test = cases.test
const temporary = cases.temporary
const checkEvents = cases.entry(legacyG3Events.checkEvents, candidate.checkEvents)

const contractsDir = path.resolve(import.meta.dirname, '../../docs/architecture')
const fixturesDir = path.join(import.meta.dirname, 'fixtures')
const goodSrc = path.join(fixturesDir, 'good/src')

test('A: the good project has no G3 violations', () => {
  assert.deepEqual(checkEvents(goodSrc, contractsDir), [])
})

test('B: each broken fixture reports exactly one violation', () => {
  const cases: Array<{ name: string; expected: Violation }> = [
    {
      name: 'missing-publish',
      expected: {
        gate: 'G3',
        file: 'catalogue/module.ts',
        line: 1,
        rule: 'G3-event-edge',
        message: 'manifest misses publish: catalogue -> BookInstanceAddedToCatalogue',
      },
    },
    {
      name: 'extra-publish',
      expected: {
        gate: 'G3',
        file: 'catalogue/module.ts',
        line: 2,
        rule: 'G3-event-edge',
        message: 'publish not in events: catalogue -> BookReturned',
      },
    },
    {
      name: 'extra-handler',
      expected: {
        gate: 'G3',
        file: 'catalogue/module.ts',
        line: 3,
        rule: 'G3-event-edge',
        message: 'handler not in events: BookPlacedOnHold -> catalogue',
      },
    },
    {
      name: 'unknown-component',
      expected: {
        gate: 'G3',
        file: 'catalogue/module.ts',
        line: 3,
        rule: 'G3-manifest-component',
        message: 'unknown component in manifest: patron',
      },
    },
    {
      name: 'duplicate-event',
      expected: {
        gate: 'G3',
        file: 'catalogue/module.ts',
        line: 2,
        rule: 'G3-manifest-shape',
        message:
          'event listed twice: catalogue publishes BookInstanceAddedToCatalogue',
      },
    },
    {
      name: 'not-a-literal',
      expected: {
        gate: 'G3',
        file: 'catalogue/module.ts',
        line: 1,
        rule: 'G3-manifest-shape',
        message: 'manifest not in the accepted shape',
      },
    },
    {
      name: 'missing-handler',
      expected: {
        gate: 'G3',
        file: 'lending/module.ts',
        line: 1,
        rule: 'G3-event-edge',
        message: 'manifest misses handler: BookReturned -> dailysheet',
      },
    },
    // Review additions: a template anywhere, a repeated component, and a missing manifest.
    {
      name: 'template-event',
      expected: {
        gate: 'G3',
        file: 'catalogue/module.ts',
        line: 2,
        rule: 'G3-manifest-shape',
        message: 'manifest not in the accepted shape',
      },
    },
    {
      name: 'duplicate-component',
      expected: {
        gate: 'G3',
        file: 'lending/module.ts',
        line: 36,
        rule: 'G3-manifest-shape',
        message: 'component listed twice: handles book',
      },
    },
    {
      name: 'missing-manifest',
      expected: {
        gate: 'G3',
        file: 'catalogue/index.ts',
        line: 1,
        rule: 'G3-module-missing',
        message: 'module.ts missing for catalogue',
      },
    },
  ]

  assert.deepEqual(
    readdirSync(path.join(fixturesDir, 'g3')).sort(),
    cases.map((fixture) => fixture.name).sort(),
  )

  for (const fixture of cases) {
    const srcDir = path.join(fixturesDir, 'g3', fixture.name, 'src')
    assert.deepEqual(checkEvents(srcDir, contractsDir), [fixture.expected], fixture.name)
  }
})

test('C: a missing src directory returns no violations', () => {
  const srcDir = path.join(fixturesDir, 'g3/does-not-exist/src')
  assert.deepEqual(checkEvents(srcDir, contractsDir), [])
})

// Review addition: a manifest the scanner cannot read is reported, not thrown.
test('G3: an unreadable manifest is a violation', () => {
  const dir = temporary('g3-')
  try {
    mkdirSync(path.join(dir, 'catalogue'))
    writeFileSync(path.join(dir, 'catalogue', 'module.ts'), "export const manifest = { publishes: { catalogue: ['Caf\u00e9'] }, handles: {} } as const\n")
    assert.deepEqual(checkEvents(dir, contractsDir), [
      { gate: 'G3', file: 'catalogue/module.ts', line: 1, rule: 'G3-manifest-shape', message: 'manifest not in the accepted shape' },
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

cases.verifyInventory()
