import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import nodeTest from 'node:test'
import { gateCases } from './gate-cases.ts'

/** The original, unconfigured VM run supplies the expected full C# outcomes.
 * The existing inventory also checks the identity of every input, including temporary trees. */
export function csharpCases(file: string) {
  const hashes = new Map<string, ReturnType<typeof createHash>>()
  const repo = path.resolve(import.meta.dirname, '../../..')
  const suite = path.basename(file, '.test.ts')
  const cases = gateCases(file, (entry, id, outcome) => {
    const hash = hashes.get(entry) ?? createHash('sha256')
    hash.update(JSON.stringify([id, outcome], (_key, value: unknown) => {
      if (value instanceof Set) return { set: [...value] }
      if (value instanceof Map) return { map: [...value] }
      return typeof value === 'string' ? value.replaceAll(repo + '/', '<checkout>/') : value
    }) + '\n')
    hashes.set(entry, hash)
  })
  function verifyInventory() {
    cases.verifyInventory()
    nodeTest('V-7: ' + suite + ' reproduces the original C# outcomes', () => {
      const pins: Record<string, unknown> = JSON.parse(readFileSync(path.join(import.meta.dirname, '../migration/csharp-outcomes.json'), 'utf8'))
      const actual = Object.fromEntries([...hashes].map(([entry, hash]) => [entry, hash.digest('hex')]))
      try { assert.deepEqual(actual, pins[suite]) }
      catch (error) {
        console.log('V7_CSHARP_OUTCOMES ' + JSON.stringify({ suite, actual }))
        throw error
      }
    })
  }
  return { ...cases, verifyInventory }
}
