import assert from 'node:assert/strict'
import {
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import { gateCases } from './test-support/gate-cases.ts'
import { candidate } from './test-support/node-candidate.ts'

import * as legacyImports from './fixtures/v7-legacy/imports.ts'
import { ImportError } from './scanned.ts'

const cases = gateCases(import.meta.filename)
const test = cases.test
const temporary = cases.temporary
const buildImportGraph = cases.entry(legacyImports.buildImportGraph, candidate.buildImportGraph)
const findCycles = cases.entry(legacyImports.findCycles)
const resolveImport = cases.entry(legacyImports.resolveImport)
const scanImports = cases.entry(legacyImports.scanImports, candidate.scanImports)
const scanSource = cases.entry(legacyImports.scanSource, candidate.scanSource)

const fixtureDir = path.join(import.meta.dirname, 'fixtures/imports')

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function expectImportError(
  run: () => unknown,
  file: string,
  line: number,
  text: string | RegExp,
): void {
  try {
    run()
  } catch (error) {
    assert.ok(error instanceof ImportError, `expected ImportError, got ${String(error)}`)
    assert.equal(error.file, file)
    assert.equal(error.line, line)
    assert.match(error.message, new RegExp(`^${escapeRegExp(file)}:${line}: `))
    if (typeof text === 'string') {
      assert.ok(
        error.message.includes(text),
        `expected message to contain "${text}", got "${error.message}"`,
      )
    } else {
      assert.match(error.message, text)
    }
    return
  }
  assert.fail(`expected ${file}:${line} to be rejected`)
}

test('A: side-effect and dynamic imports', () => {
  assert.deepEqual(scanImports("import './x.ts'", 'f.ts'), [
    { specifier: './x.ts', line: 1, typeOnly: false, kind: 'side-effect' },
  ])
  assert.deepEqual(scanImports("import('./x.ts')", 'f.ts'), [
    { specifier: './x.ts', line: 1, typeOnly: false, kind: 'dynamic' },
  ])
})

test('A: static imports and type-only detection', () => {
  const source = [
    "import { a } from './a.ts'",
    "import type { B } from './b.ts'",
    "import type C from './c.ts'",
    "import { type D } from './d.ts'",
    "import type from './e.ts'",
    "import * as ns from './f.ts'",
  ].join('\n')
  assert.deepEqual(scanImports(source, 'f.ts'), [
    { specifier: './a.ts', line: 1, typeOnly: false, kind: 'import' },
    { specifier: './b.ts', line: 2, typeOnly: true, kind: 'import' },
    { specifier: './c.ts', line: 3, typeOnly: true, kind: 'import' },
    { specifier: './d.ts', line: 4, typeOnly: false, kind: 'import' },
    { specifier: './e.ts', line: 5, typeOnly: false, kind: 'import' },
    { specifier: './f.ts', line: 6, typeOnly: false, kind: 'import' },
  ])
})

test('A: re-exports, and other exports are ignored', () => {
  const source = [
    "export * from './a.ts'",
    "export type * from './b.ts'",
    "export type { C } from './c.ts'",
    "export { d } from './d.ts'",
    "export { e }",
    'export const f = 1',
    'export type G = string',
    'export default f',
  ].join('\n')
  assert.deepEqual(scanImports(source, 'f.ts'), [
    { specifier: './a.ts', line: 1, typeOnly: false, kind: 'export' },
    { specifier: './b.ts', line: 2, typeOnly: true, kind: 'export' },
    { specifier: './c.ts', line: 3, typeOnly: true, kind: 'export' },
    { specifier: './d.ts', line: 4, typeOnly: false, kind: 'export' },
  ])
})

test('A: multi-line import reports the line of its import token', () => {
  const source = ["// header", '', 'import {', '  a,', '  b', "} from './x.ts'"].join('\n')
  assert.deepEqual(scanImports(source, 'f.ts'), [
    { specifier: './x.ts', line: 3, typeOnly: false, kind: 'import' },
  ])
})

test('A: comments, strings and template text are skipped', () => {
  const source = [
    "// import './a.ts'",
    "/* import './b.ts' */",
    'const s = "import \'./c.ts\'"',
    'const t = `import "./d.ts"`',
    'const u = `${ "import \'./f.ts\'" }`',
    'const v = `${ `nested ${ \'import "./g.ts"\' }` }`',
    'const w = `nothing to see here`',
  ].join('\n')
  assert.deepEqual(scanImports(source, 'f.ts'), [])
  assert.deepEqual(scanImports('const d = import.meta.dirname', 'f.ts'), [])
  assert.deepEqual(scanImports('obj.require(x)', 'f.ts'), [])
  assert.deepEqual(scanImports('obj.import(x)', 'f.ts'), [])
})

test('A: code inside a template expression is scanned', () => {
  const source = [
    'const a = `text import "./no.ts"`',
    "const b = `x ${ await import('./yes.ts') }`",
    'const c = `${`nested ${ (await import("./nested.ts")).y }`}`',
  ].join('\n')
  assert.deepEqual(scanImports(source, 'f.ts'), [
    { specifier: './yes.ts', line: 2, typeOnly: false, kind: 'dynamic' },
    { specifier: './nested.ts', line: 3, typeOnly: false, kind: 'dynamic' },
  ])
})

test('A: a hashbang first line is skipped', () => {
  assert.deepEqual(
    scanImports("#!/usr/bin/env node\nimport { a } from './x.ts'", 'f.ts'),
    [{ specifier: './x.ts', line: 2, typeOnly: false, kind: 'import' }],
  )
})

test('A: scanSource reports each hazard and ignores property access and strings', () => {
  const source = [
    'process',
    'globalThis',
    'global',
    "eval('1')",
    "Function('1')",
    'getBuiltinModule',
    'createRequire',
    'dlopen',
    'obj.constructor',
    'const r = /x/',
    'obj.process',
    "const s = 'eval'",
    'globalThis.process',
  ].join('\n')
  assert.deepEqual(scanSource(source, 'f.ts').hazards, [
    { name: 'process', line: 1 },
    { name: 'globalThis', line: 2 },
    { name: 'global', line: 3 },
    { name: 'eval', line: 4 },
    { name: 'Function', line: 5 },
    { name: 'getBuiltinModule', line: 6 },
    { name: 'createRequire', line: 7 },
    { name: 'dlopen', line: 8 },
    { name: '.constructor', line: 9 },
    { name: 'regex literal', line: 10 },
    { name: 'globalThis', line: 13 },
  ])
  assert.deepEqual(scanSource('process.getBuiltinModule', 'f.ts').hazards, [
    { name: 'process', line: 1 },
    { name: 'getBuiltinModule', line: 1 },
  ])
})

test('A: malformed input fails', () => {
  expectImportError(
    () => scanImports('const t = `oops', 'f.ts'),
    'f.ts',
    1,
    'cannot analyse file',
  )
  expectImportError(
    () => scanImports("const a = 1\nconst s = 'oops", 'f.ts'),
    'f.ts',
    2,
    'cannot analyse file',
  )
  expectImportError(
    () => scanImports('const a = 1\n/* oops', 'f.ts'),
    'f.ts',
    2,
    'cannot analyse file',
  )
})

test('A: require and unrecognised import tokens fail', () => {
  expectImportError(
    () => scanImports("const x = require('./x.ts')", 'f.ts'),
    'f.ts',
    1,
    'require is not allowed',
  )
  expectImportError(
    () => scanImports('const a = 1\nconst x = require(x)', 'f.ts'),
    'f.ts',
    2,
    'require is not allowed',
  )
  expectImportError(
    () => scanImports('const a = 1\nimport(name)', 'f.ts'),
    'f.ts',
    2,
    'non-literal dynamic import',
  )
  expectImportError(
    () => scanImports('const a = 1\nimport foo = bar', 'f.ts'),
    'f.ts',
    2,
    'unrecognised import',
  )
})

test('B: resolveImport resolves built-ins and files', () => {
  const srcDir = path.join(fixtureDir, 'ok/src')
  const fromFile = path.join(srcDir, 'a.ts')
  assert.deepEqual(resolveImport(fromFile, 'node:path', srcDir), {
    kind: 'builtin',
    name: 'path',
  })
  assert.deepEqual(resolveImport(fromFile, './b.ts', srcDir), {
    kind: 'file',
    path: path.join(srcDir, 'b.ts'),
  })
})

function expectPlainError(run: () => unknown, message: string): void {
  try {
    run()
  } catch (error) {
    assert.ok(error instanceof Error)
    assert.equal(error.message, message)
    return
  }
  assert.fail(`expected "${message}" to be thrown`)
}

test('B: resolveImport reports each rejection', () => {
  const srcDir = path.join(fixtureDir, 'ok/src')
  const fromFile = path.join(srcDir, 'a.ts')
  expectPlainError(
    () => resolveImport(fromFile, './nope.ts', srcDir),
    'unresolved import ./nope.ts',
  )
  expectPlainError(
    () => resolveImport(fromFile, '../outside.ts', srcDir),
    'import leaves src: ../outside.ts',
  )
  expectPlainError(
    () => resolveImport(fromFile, '../missing.ts', srcDir),
    'import leaves src: ../missing.ts',
  )
  expectPlainError(
    () => resolveImport(fromFile, './b.js', srcDir),
    'relative import must name a .ts file: ./b.js',
  )
  expectPlainError(
    () => resolveImport(fromFile, '../outside.js', srcDir),
    'relative import must name a .ts file: ../outside.js',
  )
  expectPlainError(
    () => resolveImport(fromFile, 'lodash', srcDir),
    'package import not allowed: lodash',
  )
  expectPlainError(
    () => resolveImport(fromFile, 'fs', srcDir),
    'package import not allowed: fs',
  )
})

test('B: resolveImport rejects % and backslash before anything else', () => {
  const srcDir = path.join(fixtureDir, 'ok/src')
  const fromFile = path.join(srcDir, 'a.ts')
  expectPlainError(
    () => resolveImport(fromFile, './%2e%2e/b.ts', srcDir),
    'specifier may only use A-Z a-z 0-9 . _ / -: "./%2e%2e/b.ts"',
  )
  expectPlainError(
    () => resolveImport(fromFile, '..\\b.ts', srcDir),
    'specifier may only use A-Z a-z 0-9 . _ / -: "..\\\\b.ts"',
  )
})

test('B: resolveImport refuses a path through a symlink', () => {
  const root = temporary('imports-symlink-')
  try {
    const srcDir = path.join(root, 'src')
    mkdirSync(path.join(srcDir, 'real'), { recursive: true })
    writeFileSync(path.join(srcDir, 'real', 'target.ts'), 'export const x = 1\n')
    symlinkSync(path.join(srcDir, 'real'), path.join(srcDir, 'link'))
    const fromFile = path.join(srcDir, 'a.ts')
    writeFileSync(fromFile, 'export const x = 1\n')
    expectPlainError(
      () => resolveImport(fromFile, './link/target.ts', srcDir),
      'import through a symlink: ./link/target.ts',
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

function relativeTo(directory: string, file: string): string {
  if (file.startsWith('node:')) return file
  return path.relative(directory, file).split(path.sep).join('/')
}

test('C: the ok fixture graph has the exact edges and no value cycle', () => {
  const srcDir = path.join(fixtureDir, 'ok/src')
  const graph = buildImportGraph(srcDir)

  assert.deepEqual(
    graph.files,
    ['a.ts', 'b.ts', 'c.ts', 'd.ts'].map((name) => path.join(srcDir, name)),
  )
  assert.deepEqual(
    graph.edges.map((edge) => ({
      from: relativeTo(srcDir, edge.from),
      to: relativeTo(srcDir, edge.to),
      line: edge.line,
      typeOnly: edge.typeOnly,
    })),
    [
      { from: 'a.ts', to: 'b.ts', line: 1, typeOnly: false },
      { from: 'a.ts', to: 'c.ts', line: 2, typeOnly: false },
      { from: 'a.ts', to: 'd.ts', line: 3, typeOnly: true },
      { from: 'a.ts', to: 'node:path', line: 4, typeOnly: false },
      { from: 'd.ts', to: 'a.ts', line: 1, typeOnly: true },
    ],
  )
  assert.deepEqual(findCycles(graph), [])
})

test('D: the cycle fixture reports exactly one value cycle', () => {
  const srcDir = path.join(fixtureDir, 'cycle/src')
  const graph = buildImportGraph(srcDir)
  const expected = ['x.ts', 'y.ts', 'z.ts'].map((name) => path.join(srcDir, name))
  assert.deepEqual(findCycles(graph), [expected])
})

test('E: buildImportGraph rejects missing, package and escaping imports', () => {
  const cases = [
    {
      name: 'missing',
      line: 1,
      text: 'unresolved import ./nope.ts',
    },
    {
      name: 'package',
      line: 2,
      text: 'package import not allowed: lodash',
    },
    {
      name: 'escape',
      line: 1,
      text: 'import leaves src: ../outside.ts',
    },
  ]

  for (const fixture of cases) {
    const srcDir = path.join(fixtureDir, fixture.name, 'src')
    const file = path.join(srcDir, 'a.ts')
    expectImportError(
      () => buildImportGraph(srcDir),
      file,
      fixture.line,
      fixture.text,
    )
  }
})

// Review addition: regular expression literals and numbers.
test('A: quotes and backticks inside a regex literal do not hide imports', () => {
  const source = [
    "const fence = /^(`{3,}|~{3,})(.*)$/",
    "const quote = /'/g",
    "import { a } from './a.ts'",
    'const half = 4 / 2',
    'const ratio = (a + 1) / 2 / 3',
    "function f() { return /[/']/.test('x') }",
    "import './b.ts'",
  ].join('\n')
  assert.deepEqual(
    scanImports(source, 'f.ts').map((ref) => [ref.specifier, ref.line]),
    [
      ['./a.ts', 3],
      ['./b.ts', 7],
    ],
  )
})

test('A: an unterminated regex literal cannot be analysed', () => {
  expectImportError(() => scanImports("const r = /abc\nimport './x.ts'", 'f.ts'), 'f.ts', 1, 'cannot analyse file')
})

// Review addition: the scanner reads the verify tools themselves (they contain regexes with backticks and quotes).
// V-6 step 4: imports.ts now reads through scanned.ts and source.ts (the file changed, not the reader).
test('A: the verify tools scan to exactly their imports', () => {
  const specifiers = (name: string, input = name): string[] =>
    scanImports(readFileSync(path.join(import.meta.dirname, input), 'utf8'), name).map((ref) => ref.specifier)
  assert.deepEqual(specifiers('contracts.ts'), ['node:fs', 'node:path', './checked.ts'])
  const expected = ['node:fs', 'node:path', './checked.ts', './scanned.ts', './source.ts']
  // This inline case measures source bytes as an argument. Replay the original and retain the live check.
  assert.deepEqual(specifiers('imports.ts', 'migration/imports-before-step4.ts.txt'), expected)
  const current = readFileSync(path.join(import.meta.dirname, 'imports.ts'), 'utf8')
  assert.deepEqual(legacyImports.scanImports(current, 'imports.ts').map(ref => ref.specifier),
    [...expected.slice(0, 3), './repository-config.ts', ...expected.slice(3)])
})

// Second review additions: each hole the re-review found has a test that fails on the old scanner.
test('A: characters a "//" comment ends on, and non-ASCII, cannot be analysed', () => {
  for (const [label, source] of [
    ['lone CR', "// note\rimport { b } from '../b.ts'"],
    ['U+2028', "// note\u2028import { b } from '../b.ts'"],
    ['no-break space', "export\u00a0* from './x.ts'"],
  ]) {
    assert.throws(() => scanSource(source as string, 'f.ts'), /character not allowed \(ASCII and LF only\)/, label as string)
  }
})

test('A: a backslash in code (a unicode escape in a name) cannot be analysed', () => {
  assert.throws(() => scanSource('\\u0070rocess.exit()', 'f.ts'), /backslash outside a string/)
})

test('A: an unrecognised from-string fails instead of dropping the edge', () => {
  assert.throws(() => scanSource("export * as \"ns\" from './x.ts'", 'f.ts'), /unrecognised import or export/)
})

// V-6 step 4 (this input was a DIVERGENCES row of the equivalence test): the parser knows the "/" after ")"
// starts a regular expression, so the file is read, with its regex hazard and the import after it. The hand lexer
// guessed division there and failed closed ("a division followed by a quote").
test('A: a regular expression after ")" is read: its hazard and the import after it', () => {
  const scanned = scanSource("if (ok) /\"/.test(s); await import('./x.ts') // \"", 'f.ts')
  assert.deepEqual(scanned.hazards, [{ name: 'regex literal', line: 1 }])
  assert.deepEqual(scanned.refs, [{ specifier: './x.ts', line: 1, typeOnly: false, kind: 'dynamic' }])
})

test('A: spread and constructor keys are hazards', () => {
  const names = (source: string): string[] => scanSource(source, 'f.ts').hazards.map((hazard) => hazard.name)
  assert.deepEqual(names('const g = { ...globalThis }'), ['globalThis'])
  assert.deepEqual(names('const { constructor: F } = () => 1'), ['constructor'])
  assert.deepEqual(names("const F = f['constructor']"), ['constructor'])
  assert.deepEqual(names("m['createRequire'](u)"), ['createRequire'])
  assert.deepEqual(names('const p = process.env.PORT; const a = process.argv'), ['process.env', 'process.argv'])
  assert.deepEqual(names("process['getBuiltinModule']"), ['process', 'getBuiltinModule'])
  assert.deepEqual(names('class A { constructor() {} }'), [])
})

test('B: a tab in a relative specifier is rejected', () => {
  assert.throws(
    () => resolveImport(path.join(fixtureDir, 'ok/src/a.ts'), './.\t./b.ts', path.join(fixtureDir, 'ok/src')),
    /specifier may only use/,
  )
})

test('A: sql-tagged templates are recorded with ? placeholders', () => {
  const source = [
    'const a = db.sql`SELECT * FROM books WHERE id = ${1} AND name = ${name}`',
    'const b = sql`SELECT 1`',
    'const c = other`SELECT 2`',
  ].join('\n')
  assert.deepEqual(scanSource(source, 'f.ts').sqlTemplates, [
    { line: 1, text: 'SELECT * FROM books WHERE id = ? AND name = ?' },
    { line: 2, text: 'SELECT 1' },
  ])
})

test('A: .exec, .prepare and their bracket strings are recorded', () => {
  const source = [
    "d.exec('SELECT 1')",
    "db.prepare('SELECT 2')",
    'obj.exec',
    'f(x.exec(1))',
    "d.exec?.('SELECT 3')",
    "d['prepare']('SELECT 4');",
    '(checkedSql: string) => d.prepare(checkedSql);',
    '(checkedSql: string) => d.exec(checkedSql);',
    '(text: string) => d.prepare(text)',
  ].join('\n')
  assert.deepEqual(scanSource(source, 'f.ts').calls, [
    { line: 1, name: 'exec', arg: 'SELECT 1', checked: false },
    { line: 2, name: 'prepare', arg: 'SELECT 2', checked: false },
    { line: 3, name: 'exec', arg: null, checked: false },
    { line: 4, name: 'exec', arg: null, checked: false },
    { line: 5, name: 'exec', arg: null, checked: false },
    { line: 6, name: 'prepare', arg: null, checked: false },
    // J06: only this exact shape is a checked prepare.
    { line: 7, name: 'prepare', arg: null, checked: true },
    { line: 8, name: 'exec', arg: null, checked: false },
    { line: 9, name: 'prepare', arg: null, checked: false },
  ])
})

// Review addition: only `.sql` directly followed by a backtick is the accepted tag.
test('A: a non-tagged sql access or sql string is recorded as a misuse', () => {
  const source = [
    'const a = db.sql`SELECT 1`',
    'const b = db.sql<{ id: number }>`SELECT 2`',
    'const c = db.sql',
    "const d = db['sql']",
    'const e = sql`SELECT 3`',
  ].join('\n')
  assert.deepEqual(scanSource(source, 'f.ts').sqlMisuses, [
    { line: 2 },
    { line: 3 },
    { line: 4 },
  ])
})

// Review of the strict-flags change: a backslash as the last character used to read past the end
// as undefined and fail; `charAt` reads '' there, so the end of input is checked explicitly.
test('a backslash at the very end of a file fails closed', () => {
  assert.throws(() => scanImports("const x = 'a\\", 'end.ts'), ImportError)
})

cases.verifyInventory()
