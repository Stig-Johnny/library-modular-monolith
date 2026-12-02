import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { scanSource, tokenize } from './fixtures/v7-legacy/imports.ts'
import { ImportError } from './scanned.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const pins: { verifier: string[]; expected: unknown } =
  JSON.parse(readFileSync(path.join(import.meta.dirname, 'migration/reader-results.json'), 'utf8'))

function files(directory: string): string[] {
  const root = path.join(repo, directory)
  return readdirSync(root, { withFileTypes: true, recursive: true })
    .filter(entry => entry.isFile())
    .map(entry => path.relative(repo, path.join(entry.parentPath, entry.name))).sort()
}

function outcome(run: () => unknown) {
  try { return { returned: run() } }
  catch (error) {
    if (!(error instanceof ImportError)) throw error
    return { threw: { name: error.name, message: error.message, file: error.file, line: error.line } }
  }
}

/** Hash each ordered return value or refusal together with its input identity. The separate
 * input digest shows that both VM measurements read exactly the same paths and bytes. */
function measure(paths: string[], archived: ReadonlyMap<string, string> = new Map()) {
  const inputs = createHash('sha256')
  const results = createHash('sha256')
  let scanned = 0
  for (const file of paths) {
    const input = path.join(repo, archived.get(file) ?? file)
    const bytes = readFileSync(input)
    inputs.update(JSON.stringify([file, createHash('sha256').update(bytes).digest('hex')]) + '\n')
    if (!file.endsWith('.ts')) continue
    const source = readFileSync(input, 'utf8')
    const tokens = outcome(() => tokenize(source, file))
    const scan = outcome(() => scanSource(source, file))
    results.update(JSON.stringify([file, tokens, scan]) + '\n')
    scanned++
  }
  return { files: paths.length, scanned, inputs: inputs.digest('hex'), results: results.digest('hex') }
}

test('V-7: shared traversal reproduces the independent Step 1 VM reader baseline', () => {
  // When a pinned verifier file changes, keep its original bytes as text. Both readers still
  // receive the original .ts path; live-verifier.test.ts checks the current implementation.
  const directory = 'tools/verify/migration/reader-inputs'
  const originals = pins.verifier.map(file => 'tools/verify/' + file)
  const archived = new Map<string, string>()
  for (const copy of files(directory)) {
    const original = 'tools/verify/' + path.relative(directory, copy).replace(/\.txt$/, '')
    assert.ok(copy.endsWith('.ts.txt') && originals.includes(original), 'unexpected archived scanner input: ' + copy)
    archived.set(original, copy)
  }
  const measured = {
    real: measure([...files('apps/node/src'), ...files('apps/node/test')]),
    fixtures: measure(files('tools/verify/fixtures').filter(file => !file.startsWith('tools/verify/fixtures/v7-legacy/'))),
    verifier: measure(originals, archived),
  }
  try { assert.deepEqual(measured, pins.expected) }
  catch (error) {
    console.log('V7_READER_BASELINE ' + JSON.stringify(measured))
    throw error
  }
})
