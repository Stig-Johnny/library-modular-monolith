import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { resolveImport, scanImports, tokenize } from './imports.ts'
import { parse, scanTree } from './source.ts'
import type { ImportRef } from './scanned.ts'

const root = import.meta.dirname
const parser = '../../node_modules/typescript/lib/typescript.js'
const excludedDirectories = new Set(['fixtures', 'migration', 'test-support', 'test', 'tests', '__tests__', 'types', 'node_modules'])
const safeFacades = ['contracts.ts', 'flows.ts']

function closure(entries: string[], children: (file: string) => string[]): Set<string> {
  const reached = new Set(entries)
  for (const file of reached) for (const child of children(file)) reached.add(child)
  return reached
}

// Node erases a whole import type or export type statement. The archive restriction below also
// checks those edges: a production type cannot depend on the migration harness. The scanner
// conservatively reports import() type queries among its dynamic references.
function runtime(refs: ImportRef[]): ImportRef[] { return refs.filter(ref => !ref.typeOnly) }

const readers = new Set(['existsSync', 'lstatSync', 'readFileSync', 'readdirSync'])
const descriptorReader = 'engine/config-snapshot.ts'

function checkSafeModule(file: string, text: string): void {
  const tree = parse(text, file)
  const { refs, hazards } = scanTree(tree)
  const builtins = runtime(refs).filter(ref => ref.specifier.startsWith('node:'))
  const allowed = new Set(['node:fs', 'node:assert/strict', 'node:path', 'node:util', 'node:crypto'])
  for (const ref of builtins) assert.ok(allowed.has(ref.specifier), file + ': unexpected capability ' + ref.specifier)
  assert.deepEqual(hazards.filter(hazard => !['regex literal', 'process', 'process.argv'].includes(hazard.name)), [], file)
  const tokens = tokenize(text, file)
  for (const [at, token] of tokens.entries()) {
    if (token.type !== 'identifier' || token.value !== 'process') continue
    assert.ok(file === 'flows.ts' && tokens[at + 1]?.value === '.' && ['argv', 'exitCode'].includes(tokens[at + 2]?.value ?? ''),
      file + ': unexpected process access')
  }

  if (file === descriptorReader) {
    // openSync can also create or truncate files. Only this implementation opens descriptors
    // with fixed O_RDONLY flags and reads through them. Do not grant openSync to other modules.
    assert.equal(createHash('sha256').update(text).digest('hex'),
      'f27cc72892506d6d4fb2cd771655860bc2e1b7fffacdd9f7aca3b60836e42f64',
      'review descriptor open flags and all uses before updating the read-only snapshot digest')
    return
  }

  // Account for every reference to these built-ins, including a re-export or dynamic import.
  // Only a named import of the listed operations can satisfy that count.
  const permissions: ReadonlyMap<string, ReadonlySet<string>> = new Map([
    ['node:fs', readers], ['node:crypto', new Set(['createHash'])], ['node:util', new Set(['TextDecoder'])],
  ])
  let named = 0
  for (const statement of tree.statements) {
    if (!('importClause' in statement)) continue
    const clause = tokenize(text.slice(statement.pos, statement.end), file)
    if (clause.at(-1)?.value === ';') clause.pop()
    const specifier = clause.at(-1)
    if (specifier?.type !== 'string' || clause[1]?.value === 'type') continue
    const names = permissions.get(specifier.value)
    if (!names) continue
    assert.ok(clause[1]?.value === '{' && clause.at(-3)?.value === '}' && clause.at(-2)?.value === 'from',
      file + ': import ' + specifier.value + ' operations by name')
    for (const part of clause.slice(2, -3)) {
      assert.ok(part.value === ',' || (part.type === 'identifier' && names.has(part.value)),
        file + ': unexpected ' + specifier.value + ' binding ' + part.value)
    }
    named += 1
  }
  assert.equal(named, builtins.filter(ref => permissions.has(ref.specifier)).length, file + ': unaccounted capability')
}

test('production verifier modules exclude the oracle, standalone commands exclude the parser, and app test facades only read', () => {
  const files = new Set(readdirSync(root, { recursive: true }).filter(file => file.endsWith('.ts') &&
    !/\.(?:test|spec|d)\.ts$/.test(file) && !file.split(path.sep).some(part => excludedDirectories.has(part))))
  const edges = new Map<string, string[]>()
  for (const file of files) {
    const absolute = path.join(root, file)
    const refs = scanImports(readFileSync(absolute, 'utf8'), file)
    const imports: string[] = []
    for (const ref of refs) {
      if (ref.specifier === parser) {
        assert.equal(file, 'source.ts', 'only the reviewed module loads the parser')
        continue
      }
      const target = resolveImport(absolute, ref.specifier, root, 'tools/verify')
      if (target.kind === 'builtin') {
        assert.ok(target.name !== 'test' && !target.name.startsWith('test/'), file + ': production import from node:test')
        continue
      }
      const relative = path.relative(root, target.path)
      assert.ok(files.has(relative), file + ':' + ref.line + ': production import of ' + relative)
      if (!ref.typeOnly) imports.push(relative)
    }
    edges.set(file, imports)
  }
  const children = (file: string) => {
    const targets = edges.get(file)
    assert.ok(targets, 'missing production module ' + file)
    return targets
  }
  for (const file of [...safeFacades, 'dotnet-build-files.ts', 'lockfile.ts']) {
    assert.ok(!closure([file], children).has('source.ts'), file + ' reaches the TypeScript loader')
  }
  for (const file of closure(safeFacades, children)) checkSafeModule(file, readFileSync(path.join(root, file), 'utf8'))
})

test('the dependency walk follows re-exports, literal dynamic imports and cycles, and refuses unreadable loads', () => {
  const samples: Record<string, string> = {
    face: "export type { T } from 'types'\nexport * from 'bridge'",
    bridge: "import type { T } from 'types'\nexport const load = () => import('reader')",
    reader: "import 'face'",
  }
  const refs = (file: string) => scanImports(samples[file] ?? '', file + '.ts')
  assert.deepEqual(refs('face').map(ref => [ref.specifier, ref.typeOnly]), [['types', true], ['bridge', false]])
  assert.deepEqual([...closure(['face'], file => runtime(refs(file)).map(ref => ref.specifier))], ['face', 'bridge', 'reader'])
  assert.throws(() => scanImports('const read = name => import(name)', 'unknown.ts'), /non-literal dynamic import/)
  for (const source of ["export * from 'node:fs'", "const load = () => import('node:fs')",
    "import { writeFileSync as emit } from 'node:fs'", "import { openSync } from 'node:fs'", "import 'node:child_process'"]) {
    assert.throws(() => checkSafeModule('bridge.ts', source))
  }
})
