import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import nodeTest from 'node:test'

type Outcome<T> = { returned: true; value: T } | { returned: false; error: unknown }

function capture<T>(run: () => T): Outcome<T> {
  try {
    return { returned: true, value: run() }
  } catch (error) {
    return { returned: false, error }
  }
}

function errorDetails(error: unknown): unknown {
  if (!(error instanceof Error)) return error
  const fields = Object.fromEntries(Object.getOwnPropertyNames(error)
    .filter((key) => key !== 'stack')
    .map((key) => [key, Reflect.get(error, key)]))
  return { className: error.constructor.name, name: error.name, message: error.message, fields }
}

/** Run both readers before comparing, including when the existing gate refuses the input. */
export function compareOutcomes<T>(caseId: string, legacy: () => T, candidate: () => T): T {
  const left = capture(legacy)
  const right = capture(candidate)
  const mismatch = `gate results differ for ${caseId}`
  if (left.returned) {
    assert.ok(right.returned, mismatch)
    assert.deepEqual(right.value, left.value, mismatch)
    return left.value
  }
  assert.ok(!right.returned, mismatch)
  assert.deepEqual(errorDetails(right.error), errorDetails(left.error), mismatch)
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

export function gateCases(suiteFile: string) {
  const suite = path.basename(suiteFile, '.test.ts')
  const titles = new Set<string>()
  const active = new AsyncLocalStorage<string>()
  const invocations = new Map<string, number>()
  const ids: Ids = new Map()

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
      const id = JSON.stringify([...group, ordinal])
      const observed = ids.get(legacy.name) ?? []
      observed.push(id)
      ids.set(legacy.name, observed)
      return candidate === undefined ? legacy(...args) : compareOutcomes(id, () => legacy(...args), () => candidate(...args))
    }
  }

  /** Register last, after this file's test groups. A fresh measurement never approves itself. */
  function verifyInventory(): void {
    nodeTest(`V-7: ${suite} runtime gate case inventory`, () => {
      const pins: Record<string, unknown> = JSON.parse(readFileSync(path.join(import.meta.dirname, 'inline-cases.json'), 'utf8'))
      const actual = summarize(ids)
      console.log(`V7_INVENTORY ${JSON.stringify({ suite, entries: actual })}`)
      assert.deepEqual(actual, pins[suite], `runtime case IDs changed in ${suite}`)
    })
  }

  return { test, entry, verifyInventory }
}
