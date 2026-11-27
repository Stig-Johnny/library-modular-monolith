import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { extractContracts, loadContracts, requireContract } from './contracts.ts'
import { extractActual, renderActual, summaryLines } from './extract.ts'

const contractsDir = path.resolve(import.meta.dirname, '../../docs/architecture')
const fixturesDir = path.join(import.meta.dirname, 'fixtures')
const goodSrc = path.join(fixturesDir, 'good/src')

function designedEdges(name: string): string[] {
  const contract = requireContract(loadContracts(contractsDir), 'flowchart', name)
  if (contract.kind !== 'flowchart') throw new Error(`contract ${name} is not a flowchart`)
  return contract.edges.map((edge) => `${edge.from} --> ${edge.to}`).sort()
}

test('A: the good fixture has the module edges its imports spell', () => {
  const result = extractActual(goodSrc, contractsDir)
  assert.deepEqual(result.actual.modules, [
    'catalogue --> commons',
    'lending --> catalogue',
    'lending --> commons',
    'main --> catalogue',
    'main --> commons',
    'main --> lending',
  ])
})

test('B: the good fixture has the lending component edges its imports spell', () => {
  const result = extractActual(goodSrc, contractsDir)
  assert.deepEqual(result.actual.components, [
    'book --> patron',
    'patron --> catalogue',
    'patron --> commons',
    'root --> book',
    'root --> patron',
  ])
})

test('C: the good manifests mirror all 26 designed event edges', () => {
  const result = extractActual(goodSrc, contractsDir)
  const expected = designedEdges('events')
  assert.equal(expected.length, 26)
  assert.equal(result.events.designed, 26)
  assert.deepEqual(result.events.built, expected)
  assert.deepEqual(result.events.notBuilt, [])
  assert.deepEqual(result.events.notDesigned, [])
})

test('D: a missing src is 0 built and every designed edge not built', () => {
  const result = extractActual(path.join(fixturesDir, 'does-not-exist/src'), contractsDir)
  for (const [name, comparison] of [
    ['modules', result.modules],
    ['lending-components', result.components],
    ['events', result.events],
  ] as const) {
    const expected = designedEdges(name)
    assert.deepEqual(comparison.built, [], name)
    assert.equal(comparison.designed, expected.length, name)
    assert.deepEqual(comparison.notBuilt, expected, name)
    assert.deepEqual(comparison.notDesigned, [], name)
  }
  assert.deepEqual(result.actual, { modules: [], components: [], events: [] })
})

test('E: rendered actuals are not contracts and carry the revision', () => {
  const result = extractActual(goodSrc, contractsDir)
  const markdown = renderActual(result, 'test-revision')
  assert.deepEqual(extractContracts(markdown, 'actual.md'), [])
  assert.ok(markdown.includes('test-revision'))
  assert.ok(markdown.includes('Built 6 of 6 designed edges.'))
  assert.ok(markdown.includes('Built 5 of 16 designed edges.'))
  assert.ok(markdown.includes('Built 26 of 26 designed edges.'))
  assert.ok(markdown.includes('flowchart LR'))
  assert.ok(markdown.includes('  %% generated: actual'))
  assert.ok(markdown.includes('BookPlacedOnHold{{BookPlacedOnHold}}'))
  assert.ok(markdown.includes('BookPlacedOnHold{{BookPlacedOnHold}} --> book'))
})

test('F: summaryLines reports each diagram', () => {
  const result = extractActual(goodSrc, contractsDir)
  assert.deepEqual(summaryLines(result), [
    'design vs code: modules 6/6 edges built',
    'design vs code: lending-components 5/16 edges built',
    'design vs code: events 26/26 edges built',
  ])
})

// Review addition: an undesigned edge is "not designed", never counted as built.
test('extract: an undesigned edge does not count as built', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'extract-'))
  try {
    mkdirSync(path.join(dir, 'catalogue'))
    mkdirSync(path.join(dir, 'lending'))
    writeFileSync(path.join(dir, 'catalogue', 'index.ts'), "import '../lending/index.ts'\nexport const x = 1\n")
    writeFileSync(path.join(dir, 'lending', 'index.ts'), 'export const y = 1\n')
    const result = extractActual(dir, contractsDir)
    assert.deepEqual(result.modules.built, [])
    assert.deepEqual(result.modules.notDesigned, ['catalogue --> lending'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
