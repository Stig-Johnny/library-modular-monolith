import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { configuredDotnet } from './configured-dotnet.ts'
import { loadRepositoryConfig } from './repository-config.ts'

test('a configured C# report validates a present catalog before a missing source or worker filter', () => {
  const repo = path.resolve(import.meta.dirname, '../..')
  const { library, build, parity } = loadRepositoryConfig(repo)
  library.contracts.events = 'missing-events'
  const gates = configuredDotnet(library, build, parity)
  const partial = mkdtempSync(path.join(tmpdir(), 'dotnet-partial-'))
  try {
    for (const without of [null, 'worker'] as const) {
      for (const root of [repo, partial]) {
        assert.throws(() => gates.runDotnet(root, path.join(repo, library.roots.contracts), without), /missing flowchart: missing-events/)
      }
      assert.deepEqual(gates.runDotnet(partial, path.join(partial, library.roots.contracts), without),
        { lines: [], exitCode: 0, dropped: 0 })
    }
  } finally { rmSync(partial, { recursive: true, force: true }) }
})
