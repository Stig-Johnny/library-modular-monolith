import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import nodeTest from 'node:test'
import { caseInputs } from './case-inputs.ts'

type Outcome<T> = { returned: true; value: T } | { returned: false; error: unknown }

function capture<T>(run: () => T): Outcome<T> {
  try {
    return { returned: true, value: run() }
  } catch (error) {
    return { returned: false, error }
  }
}

function errorDetails(error: unknown): unknown {
  if (!(error instanceof Error)) return { thrownValue: error }
  const fields = Object.fromEntries(Object.getOwnPropertyNames(error)
    .filter((key) => key !== 'stack')
    .map((key) => [key, Reflect.get(error, key)]))
  return { className: error.constructor.name, name: error.name, message: error.message, fields }
}

/** Run both readers before comparing, including when the existing gate refuses the input. */
export function compareOutcomes<T>(
  caseId: string, legacy: () => T, candidate: () => T, differences?: string[],
): T {
  const left = capture(legacy)
  const right = capture(candidate)
  const comparable = (result: Outcome<T>) => result.returned ? result : { returned: false, error: errorDetails(result.error) }
  try {
    assert.deepEqual(comparable(right), comparable(left), `gate results differ for ${caseId}`)
  } catch (mismatch) {
    // An existing test may catch arbitrary gate errors. The suite must still fail on a difference.
    differences?.push(caseId)
    throw mismatch
  }
  if (left.returned) return left.value
  throw left.error
}

type Ids = Map<string, string[]>

/** Counts are useful for review. The digest also pins which test exercised each entry point. */
function summarize(ids: Ids) {
  return Object.fromEntries([...ids.keys()].sort().map((entry) => {
    const names = ids.get(entry) ?? []
    return [entry, { count: names.length, sha256: createHash('sha256').update(JSON.stringify([...names].sort())).digest('hex') }]
  }))
}

export function gateCases(suiteFile: string, observe?: (entry: string, id: string, outcome: unknown) => void) {
  const suite = path.basename(suiteFile, '.test.ts')
  const inputs = caseInputs(path.resolve(import.meta.dirname, '../../..'))
  const titles = new Set<string>()
  const active = new AsyncLocalStorage<string>()
  const invocations = new Map<string, number>()
  const ids: Ids = new Map()
  const differences: string[] = []

  function test(name: string, body: Parameters<typeof nodeTest>[1]): Promise<void> {
    if (titles.has(name)) throw new Error(`duplicate case group in ${suite}: ${name}`)
    titles.add(name)
    return nodeTest(name, (t) => active.run(name, () => body(t)))
  }

  function entry<A extends unknown[], R>(legacy: (...args: A) => R, candidate?: (...args: A) => R) {
    if (candidate === legacy) throw new Error(`expected an independent candidate for ${legacy.name}`)
    return (...args: A): R => {
      const group = [suite, active.getStore() ?? '<module setup>', legacy.name]
      const key = JSON.stringify(group)
      const ordinal = (invocations.get(key) ?? 0) + 1
      invocations.set(key, ordinal)
      const id = JSON.stringify([...group, ordinal, inputs.digest(args)])
      const observed = ids.get(legacy.name) ?? []
      observed.push(id)
      ids.set(legacy.name, observed)
      const run = () => candidate === undefined ? legacy(...args) : compareOutcomes(id, () => legacy(...args), () => candidate(...args), differences)
      if (!observe) return run()
      const outcome = capture(run)
      observe(legacy.name, id, outcome.returned ? outcome : { returned: false, error: errorDetails(outcome.error) })
      if (outcome.returned) return outcome.value
      throw outcome.error
    }
  }

  /** Register last, after this file's test groups. A fresh measurement never approves itself. */
  function verifyInventory(): void {
    nodeTest(`V-7: ${suite} runtime gate case inventory`, () => {
      const pins: Record<string, unknown> = JSON.parse(readFileSync(path.join(import.meta.dirname, 'inline-cases.json'), 'utf8'))
      const actual = summarize(ids)
      try {
        assert.deepEqual(actual, pins[suite], `runtime case IDs changed in ${suite}`)
      } catch (mismatch) {
        console.log(`V7_INVENTORY ${JSON.stringify({ suite, entries: actual })}`)
        throw mismatch
      }
      assert.deepEqual(differences, [], 'gate outcomes differ')
    })
  }

  return { test, entry, verifyInventory, temporary: inputs.temporary, fromSource: inputs.fromSource,
    inventory: () => summarize(ids) }
}
