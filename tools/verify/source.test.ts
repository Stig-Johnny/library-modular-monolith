// V-6 step 1 (D53): the parser loads only as the reviewed typescript, a parse problem fails closed at its line,
// and source.ts calls nothing outside the review addendum's list (6.11).
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { ImportError } from './imports.ts'
import { diagnosticsOf, parse } from './source.ts'

/** The ts.<name> uses review addendum 6.11 allows, as source.ts names them. */
const ALLOWED = new Set([
  'createSourceFile', 'getLineAndCharacterOfPosition', 'version', 'ScriptTarget', 'ScriptKind', 'JSDocParsingMode',
  'SourceFile', 'createScanner', 'forEachChild', 'SyntaxKind', 'NodeFlags', 'LanguageVariant', 'TokenFlags',
])

function importErrorAt(run: () => unknown, line: number, message: RegExp): void {
  assert.throws(run, (error: unknown) => {
    assert.ok(error instanceof ImportError)
    assert.equal(error.line, line)
    assert.match(error.message, message)
    return true
  })
}

test('V-6: a file the parser reads returns its syntax tree', () => {
  const sourceFile = parse("import { x } from './x.ts'\nexport const y = x\n", 'ok.ts')
  assert.equal(sourceFile.statements.length, 2)
})

test('V-6: a syntax error fails closed at its line', () => {
  importErrorAt(() => parse('const a = 1\nconst b = 2\n)\n', 'bad.ts'), 3, /^bad\.ts:3: cannot analyse file: /)
})

test('V-6: the text check still comes first: a non-ASCII character fails before the parser runs', () => {
  importErrorAt(() => parse('const a = 1\nconst b = "é"\n)\n', 'text.ts'), 2, /character not allowed \(ASCII and LF only\): U\+00E9/)
})

test('V-6: a declaration file name is refused, since the parser reads it as ambient (addendum 6.11)', () => {
  importErrorAt(() => parse('export const a = 1\n', 'types.d.ts'), 1, /declaration files are not read/)
})

test('V-6: a parse result without a diagnostics list fails closed (addendum 6.14)', () => {
  importErrorAt(() => diagnosticsOf({}, 'shape.ts'), 1, /the parser reported no diagnostics list/)
  importErrorAt(() => diagnosticsOf({ parseDiagnostics: 'none' }, 'shape.ts'), 1, /no diagnostics list/)
})

test('V-6: source.ts uses nothing of typescript outside the addendum 6.11 list', () => {
  const text = readFileSync(path.join(import.meta.dirname, 'source.ts'), 'utf8')
  const used = new Set([...text.matchAll(/\bts\.([A-Za-z_]\w*)/g)].map((match) => match[1] ?? ''))
  const typed = new Set([...text.matchAll(/\bTS\.([A-Za-z_]\w*)/g)].map((match) => match[1] ?? ''))
  assert.deepEqual([...used, ...typed].filter((name) => !ALLOWED.has(name)), [])
  assert.ok(used.has('createSourceFile'), 'the scan found no ts.<name> at all')
})

test('V-6: exactly one module loads typescript, by its explicit path (addendum 6.12)', () => {
  const gates = readdirSync(import.meta.dirname).filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
  // A value load: a dynamic import, or a static import that is not `import type` (which is erased).
  const loads = /import\(\s*'[^']*typescript[^']*'|^import (?!type\b)[^\n]*from\s+'[^']*typescript[^']*'/m
  const loaders = gates.filter((name) => loads.test(readFileSync(path.join(import.meta.dirname, name), 'utf8')))
  assert.deepEqual(loaders, ['source.ts'])
})
