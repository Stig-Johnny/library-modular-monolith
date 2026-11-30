// V-6 step 1 (D53): the parser loads only as the reviewed typescript, a parse problem fails closed at its line,
// and source.ts calls nothing outside the review addendum's list (6.11).
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { ImportError, scanSource } from './imports.ts'
import { diagnosticsOf, parse, scanTree } from './source.ts'

/** The ts.<name> uses review addendum 6.11 allows, as source.ts names them. */
const ALLOWED = new Set([
  'createSourceFile', 'getLineAndCharacterOfPosition', 'version', 'ScriptTarget', 'ScriptKind', 'JSDocParsingMode',
  'SourceFile', 'createScanner', 'forEachChild', 'SyntaxKind', 'NodeFlags', 'LanguageVariant', 'TokenFlags',
  // V-6 step 2 (tokensOf): node tests from nodeTests.ts, each a node.kind comparison (6.11).
  'isRegularExpressionLiteral', 'isNoSubstitutionTemplateLiteral', 'isTemplateHead', 'isTemplateMiddle', 'isTemplateTail',
  // V-6 step 3 (scanTree): more node tests from nodeTests.ts (typescript.js 30742-31199), each a node.kind comparison.
  'isImportDeclaration', 'isImportEqualsDeclaration', 'isExportDeclaration', 'isNamespaceExport', 'isCallExpression',
  'isNewExpression', 'isImportTypeNode', 'isLiteralTypeNode', 'isMetaProperty', 'isTaggedTemplateExpression',
  'isPropertyAccessExpression', 'isQualifiedName', 'isIdentifier', 'isStringLiteral', 'isArrowFunction',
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
  for (const name of ['types.d.ts', 'types.d.mts', 'x.d.css.ts', 'dir/a.d.json.ts']) {
    importErrorAt(() => parse('export const a = 1\n', name), 1, /declaration files are not read/)
  }
})

test('V-6: a parse result without a diagnostics list fails closed (addendum 6.14)', () => {
  importErrorAt(() => diagnosticsOf({}, 'shape.ts'), 1, /the parser reported no diagnostics list/)
  importErrorAt(() => diagnosticsOf({ parseDiagnostics: 'none' }, 'shape.ts'), 1, /no diagnostics list/)
})

test('V-6: source.ts uses nothing of typescript outside the addendum 6.11 list, and never hands ts on', () => {
  const text = readFileSync(path.join(import.meta.dirname, 'source.ts'), 'utf8')
  // Every standalone `ts` or `TS` is the one declaration or `ts.<name>` with an allowed name: no alias, no
  // destructuring, no ts['name'], no export (review P2-2).
  const uses = [...text.matchAll(/(?<![.\w$])(ts|TS)\b(?!\.[A-Za-z_])/g)].map((match) => text.slice(match.index ?? 0, (match.index ?? 0) + 40))
  assert.deepEqual(uses.filter((use) => !/^ts = \(await import\('|^TS from '/.test(use)), [])
  const named = [...text.matchAll(/(?<![.\w$])(?:ts|TS)\.([A-Za-z_$][\w$]*)/g)].map((match) => match[1] ?? '')
  assert.deepEqual(named.filter((name) => !ALLOWED.has(name)), [])
  assert.ok(named.includes('createSourceFile'), 'the scan found no ts.<name> at all')
  assert.equal(/^export\b[^\n]*\bts\b/m.test(text), false, 'source.ts exports ts')
})

/** The services layer's node methods (6.11 "still not allowed"), called with a dot or a bracket string. */
const NODE_METHODS = 'getText|getFullText|getStart|getFullStart|getEnd|getWidth|getChildren|getChildCount|getChildAt|' +
  'getFirstToken|getLastToken|forEachChild|getSourceFile'

function nodeMethodCalls(text: string): string[] {
  // ts.forEachChild is the allowed function; the same name after any other receiver is the node method.
  const pattern = new RegExp(`(?<!\\bts)\\.(?:${NODE_METHODS})\\b|\\[\\s*['"\`](?:${NODE_METHODS})['"\`]\\s*\\]`, 'g')
  return [...text.matchAll(pattern)].map((match) => match[0])
}

test('V-6 step 2: source.ts calls no services node method, only the function ts.forEachChild (review P3)', () => {
  assert.deepEqual(nodeMethodCalls(readFileSync(path.join(import.meta.dirname, 'source.ts'), 'utf8')), [])
  // Negative control: each banned form is found, the allowed function is not.
  assert.deepEqual(
    nodeMethodCalls("node.getText(); n.getStart(f); node['getChildren'](); node.forEachChild(v); x.getSourceFile(); ts.forEachChild(node, v)"),
    ['.getText', '.getStart', "['getChildren']", '.forEachChild', '.getSourceFile'],
  )
})

/** Every .ts file under tools/verify, tests, types and fixtures included, relative to it. */
function verifyFiles(directory = import.meta.dirname): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name)
    if (entry.isDirectory()) return verifyFiles(full)
    return entry.name.endsWith('.ts') ? [path.relative(import.meta.dirname, full)] : []
  })
}

test('V-6: exactly one module loads typescript, by its explicit path (addendum 6.12)', () => {
  // A specifier after import, from, export ... from, require( or a call's result, in any quote and across
  // lines (review P2-3); this file's own patterns name no specifier.
  const specifier = /(?:\b(?:from|import|require)|\))\s*\(?\s*(['"`])([^'"`]*)\1/g
  const loaders = verifyFiles().filter((name) =>
    [...readFileSync(path.join(import.meta.dirname, name), 'utf8').matchAll(specifier)].some((match) => (match[2] ?? '').includes('typescript')))
  assert.deepEqual(loaders, ['source.ts'])
})

/** scanTree on a source text, as the gates would read it once switched: parse, then read the syntax tree. */
function tree(source: string): ReturnType<typeof scanTree> {
  return scanTree(parse(source, 'f.ts'))
}

/** Both readers refuse the source at the same line with the same message (the hand scanner's words). */
function sameRefusal(source: string, line: number, message: string): void {
  for (const read of [() => tree(source), () => scanSource(source, 'f.ts')]) {
    assert.throws(read, (error: unknown) => {
      assert.ok(error instanceof ImportError)
      assert.equal(error.message, `f.ts:${line}: ${message}`)
      return true
    })
  }
}

// V-6 step 3: each refusal of the design's list (section 4, step 3) and the rest the hand scanner makes. Every
// input is valid TypeScript (the parser has no diagnostic for it), so the refusal is the reader's, not the parser's.
test('V-6 step 3: import x = require(...) and import x = A.B are refused as unrecognised imports', () => {
  sameRefusal("const a = 1\nimport x = require('./x.ts')", 2, 'unrecognised import')
  sameRefusal("const a = 1\nimport type T = require('./x.ts')", 2, 'unrecognised import')
  sameRefusal('const a = 1\nimport x = A.B', 2, 'unrecognised import')
  sameRefusal("export import x = require('./x.ts')", 1, 'unrecognised import')
})

test('V-6 step 3: import defer is refused as an unrecognised import', () => {
  sameRefusal("const a = 1\nimport defer * as ns from './x.ts'", 2, 'unrecognised import')
})

test('V-6 step 3: import.source(...), import.defer(...) and any import.<name> but meta are refused', () => {
  sameRefusal("const a = 1\nconst m = import.source('./x.ts')", 2, 'unrecognised import')
  sameRefusal("const m = import.defer('./x.ts')", 1, 'unrecognised import')
  sameRefusal('const m = import.other', 1, 'unrecognised import')
  assert.deepEqual(tree('const d = import.meta.dirname').refs, [])
})

test('V-6 step 3: a dynamic import is accepted only with exactly one string literal', () => {
  sameRefusal("const a = 1\nimport('./x.ts', { with: { type: 'json' } })", 2, 'non-literal dynamic import')
  sameRefusal("import('./x.ts',)", 1, 'non-literal dynamic import')
  sameRefusal('const a = 1\nimport(name)', 2, 'non-literal dynamic import')
  sameRefusal('import(`./x.ts`)', 1, 'non-literal dynamic import')
  sameRefusal("import(('./x.ts'))", 1, 'non-literal dynamic import')
  sameRefusal("import<T>('./x.ts')", 1, 'unrecognised import')
  sameRefusal('type T = typeof import(`./x.ts`)', 1, 'non-literal dynamic import')
  assert.deepEqual(tree("type T = typeof import('./x.ts')").refs, [{ specifier: './x.ts', line: 1, typeOnly: false, kind: 'dynamic' }])
})

test('V-6 step 3: a string-named namespace re-export is refused; string names inside braces are read, as today', () => {
  sameRefusal('const a = 1\nexport * as "ns" from \'./x.ts\'', 2, 'unrecognised import or export')
  const source = "import { 'a' as b, import as c } from './a.ts'\nexport { 'd' as e } from './d.ts'"
  assert.deepEqual(tree(source), scanSource(source, 'f.ts'))
  assert.deepEqual(tree(source).refs.map((ref) => [ref.specifier, ref.kind]), [['./a.ts', 'import'], ['./d.ts', 'export']])
})

test('V-6 step 3: the tripwire: an import or from the tree does not account for fails in the hand scanner\'s words', () => {
  sameRefusal('class A {\n  import(x: string) { return x }\n}', 2, 'non-literal dynamic import')
  sameRefusal('type T = { import: string }', 1, 'unrecognised import')
  sameRefusal("let from = 1\nfrom\n'./x.ts'", 2, 'unrecognised import or export')
  sameRefusal("const a = 1\nconst x = require('./x.ts')", 2, 'require is not allowed')
})

// Design J8 and J9: the tree knows what a pattern over tokens guesses. Outside the corpus the two readers then
// differ in these ways, each stricter or more exact (the equivalence test shows the corpus has none of them).
test('V-6 step 3: where the tree reads more exactly than the hand scanner (design J8, J9)', () => {
  // A template tagged through a non-null assertion is a tagged template; the hand scanner does not see the tag.
  assert.deepEqual(tree('db.all!`SELECT 1`').sqlMisuses, [{ line: 1, otherTag: true }])
  assert.deepEqual(scanSource('db.all!`SELECT 1`', 'f.ts').sqlMisuses, [])
  // J06's checked shape is the whole body of the arrow: a call on its result is not that shape.
  const chained = '(checkedSql: string) => d.prepare(checkedSql).run()'
  assert.deepEqual(tree(chained).calls, [{ line: 1, name: 'prepare', arg: null, checked: false }])
  assert.deepEqual(scanSource(chained, 'f.ts').calls, [{ line: 1, name: 'prepare', arg: null, checked: true }])
})
