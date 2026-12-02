import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { scanSource } from './fixtures/v7-legacy/imports.ts'
import { filesBelow } from './migration/corpus.ts'
import { ImportError, type Scanned } from './scanned.ts'
import { compareOutcomes } from './test-support/gate-cases.ts'
import { candidate } from './test-support/node-candidate.ts'

test('V-7: both readers agree on each live verifier source and test', () => {
  const root = import.meta.dirname
  const files = filesBelow(root).filter(file =>
    file.endsWith('.ts') && !file.endsWith('.d.ts') && !file.startsWith('fixtures' + path.sep))
  assert.ok(files.includes('live-verifier.test.ts'), 'the scan must include newly added verifier tests')

  for (const file of files) {
    const source = readFileSync(path.join(root, file), 'utf8')
    try {
      compareOutcomes<Scanned<string>>(file, () => scanSource(source, file), () => candidate.scanSource(source, file))
    } catch (error) {
      // compareOutcomes rethrows the original refusal only after checking both outcomes.
      if (!(error instanceof ImportError)) throw error
      assert.equal(error.file, file)
    }
  }
})
