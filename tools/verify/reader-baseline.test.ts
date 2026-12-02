import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { scanSource, tokenize } from './imports.ts'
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
function measure(paths: string[]) {
  const inputs = createHash('sha256')
  const results = createHash('sha256')
  let scanned = 0
  for (const file of paths) {
    const bytes = readFileSync(path.join(repo, file))
    inputs.update(JSON.stringify([file, createHash('sha256').update(bytes).digest('hex')]) + '\n')
    if (!file.endsWith('.ts')) continue
    const source = readFileSync(path.join(repo, file), 'utf8')
    const tokens = outcome(() => tokenize(source, file))
    const scan = outcome(() => scanSource(source, file))
    results.update(JSON.stringify([file, tokens, scan]) + '\n')
    scanned++
  }
  return { files: paths.length, scanned, inputs: inputs.digest('hex'), results: results.digest('hex') }
}

test('V-7: shared traversal reproduces the independent Step 1 VM reader baseline', () => {
  const measured = {
    real: measure([...files('apps/node/src'), ...files('apps/node/test')]),
    fixtures: measure(files('tools/verify/fixtures')),
    verifier: measure(pins.verifier.map(file => 'tools/verify/' + file)),
  }
  try { assert.deepEqual(measured, pins.expected) }
  catch (error) {
    console.log('V7_READER_BASELINE ' + JSON.stringify(measured))
    throw error
  }
})
