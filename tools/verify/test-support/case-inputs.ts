import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, readlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

/** Snapshot only the fresh directories this test created. A link contributes its target spelling. */
function tree(root: string, dir = root): unknown[] {
  const entries = readdirSync(dir, { withFileTypes: true })
  entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
  return entries.map((entry) => {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) return [entry.name, 'directory', tree(root, file)]
    if (entry.isSymbolicLink()) {
      const target = readlinkSync(file)
      return [entry.name, 'link', target.startsWith(root + '/') ? '<fixture>/' + path.relative(root, target) : target]
    }
    if (!entry.isFile()) throw new Error('unsupported fixture entry: ' + entry.name)
    return [entry.name, 'file', createHash('sha256').update(readFileSync(file)).digest('hex')]
  })
}

export function caseInputs(repo: string) {
  const fixtures = new Set<string>()
  const sources = new WeakMap<object, string>()

  function temporary(prefix: string): string {
    const dir = mkdtempSync(path.join(tmpdir(), prefix))
    fixtures.add(dir)
    return dir
  }

  // The parser test supplies the original text so the inventory never walks a TypeScript AST.
  function fromSource<T extends object>(parsed: T, source: string): T {
    sources.set(parsed, source)
    return parsed
  }

  function encode(value: unknown): unknown {
    if (typeof value === 'string') {
      for (const root of fixtures) {
        if (value === root || value.startsWith(root + '/')) return ['fixture', path.relative(root, value), tree(root)]
      }
      if (value === repo || value.startsWith(repo + '/')) return ['checkout', path.relative(repo, value)]
      return value
    }
    if (value === undefined) return ['undefined']
    if (typeof value === 'function') return ['callback', Function.prototype.toString.call(value)]
    if (value === null || typeof value !== 'object') return value
    if (sources.has(value)) return ['source', sources.get(value)]
    if (Array.isArray(value)) return ['array', value.map(encode)]
    if (value instanceof Map) return ['map', [...value].map(([key, item]) => [encode(key), encode(item)])]
    if (value instanceof Set) return ['set', [...value].map(encode)]
    if (Object.getPrototypeOf(value) !== Object.prototype) throw new Error('supply the source of this opaque gate input')
    return ['record', Object.entries(value).map(([key, item]) => [key, encode(item)])]
  }

  function digest(args: unknown[]): string {
    return createHash('sha256').update(JSON.stringify(encode(args))).digest('hex')
  }

  return { temporary, fromSource, digest }
}
