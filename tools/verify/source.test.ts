// V-6 step 1 (D53): the parser loads only as the reviewed typescript, a parse problem fails closed at its line,
// and source.ts calls nothing outside the review addendum's list (6.11). Steps 3 and 4: the syntax tree reader's
// refusals, and the holes step 4 closed (review P3-1, issue #144). Since step 4 the gates read through source.ts, so
// these tests read the parser's path only; scanner-equivalence.test.ts runs every source a tree(...) or
// refused(...) call here is given through the hand scanner too, and fails on any difference DIVERGENCES does not list.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { ImportError } from './scanned.ts'
import { diagnosticsOf, parse, refsOf, scanTree, type Keyword, type Located } from './source.ts'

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
  importErrorAt(() => parse('const a = 1\nconst b = "\u00e9"\n)\n', 'text.ts'), 2, /character not allowed \(ASCII and LF only\): U\+00E9/)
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

test('V-6 step 4: only the equivalence test imports the hand scanner (imports-legacy.ts)', () => {
  const importers = verifyFiles().filter((name) =>
    /\bfrom\s*'\.\/imports-legacy\.ts'/.test(readFileSync(path.join(import.meta.dirname, name), 'utf8')))
  assert.deepEqual(importers, ['scanner-equivalence.test.ts'])
})

/** scanTree on a source text, as the gates read it since step 4: parse, then read the syntax tree. */
function tree(source: string): ReturnType<typeof scanTree> {
  return scanTree(parse(source, 'f.ts'))
}

/** The parser's path refuses the source at this line with exactly this message (the hand scanner's words). */
function refused(source: string, line: number, message: string): void {
  assert.throws(() => tree(source), (error: unknown) => {
    assert.ok(error instanceof ImportError)
    assert.equal(error.message, `f.ts:${line}: ${message}`)
    return true
  })
}

// V-6 step 3: each refusal of the design's list (section 4, step 3) and the rest the hand scanner makes. Every
// input is valid TypeScript (the parser has no diagnostic for it), so the refusal is the reader's, not the parser's.
test('V-6 step 3: import x = require(...) and import x = A.B are refused as unrecognised imports', () => {
  refused("const a = 1\nimport x = require('./x.ts')", 2, 'unrecognised import')
  refused("const a = 1\nimport type T = require('./x.ts')", 2, 'unrecognised import')
  refused('const a = 1\nimport x = A.B', 2, 'unrecognised import')
  refused("export import x = require('./x.ts')", 1, 'unrecognised import')
})

test('V-6 step 3: import defer is refused as an unrecognised import', () => {
  refused("const a = 1\nimport defer * as ns from './x.ts'", 2, 'unrecognised import')
})

test('V-6 step 3: import.source(...), import.defer(...) and any import.<name> but meta are refused', () => {
  refused("const a = 1\nconst m = import.source('./x.ts')", 2, 'unrecognised import')
  refused("const m = import.defer('./x.ts')", 1, 'unrecognised import')
  refused('const m = import.other', 1, 'unrecognised import')
  assert.deepEqual(tree('const d = import.meta.dirname').refs, [])
})

test('V-6 step 3: a dynamic import is accepted only with exactly one string literal', () => {
  refused("const a = 1\nimport('./x.ts', { with: { type: 'json' } })", 2, 'non-literal dynamic import')
  refused("import('./x.ts',)", 1, 'non-literal dynamic import')
  refused('const a = 1\nimport(name)', 2, 'non-literal dynamic import')
  refused('import(`./x.ts`)', 1, 'non-literal dynamic import')
  refused("import(('./x.ts'))", 1, 'non-literal dynamic import')
  refused("import<T>('./x.ts')", 1, 'unrecognised import')
  refused('type T = typeof import(`./x.ts`)', 1, 'non-literal dynamic import')
  assert.deepEqual(tree("type T = typeof import('./x.ts')").refs, [{ specifier: './x.ts', line: 1, typeOnly: false, kind: 'dynamic' }])
})

test('V-6 step 3: a string-named namespace re-export is refused; string names inside braces are read, as today', () => {
  refused('const a = 1\nexport * as "ns" from \'./x.ts\'', 2, 'unrecognised import or export')
  assert.deepEqual(
    tree("import { 'a' as b, import as c } from './a.ts'\nexport { 'd' as e } from './d.ts'").refs.map((ref) => [ref.specifier, ref.kind]),
    [['./a.ts', 'import'], ['./d.ts', 'export']],
  )
})

test('V-6 step 3: the tripwire: an import or from the tree does not account for fails in the hand scanner\'s words', () => {
  refused('class A {\n  import(x: string) { return x }\n}', 2, 'non-literal dynamic import')
  refused('type T = { import: string }', 1, 'unrecognised import')
  refused("let from = 1\nfrom\n'./x.ts'", 2, 'unrecognised import or export')
  refused("const a = 1\nconst x = require('./x.ts')", 2, 'require is not allowed')
})

// Design J8 and J9: the tree knows what a pattern over tokens guesses. The hand scanner reads these two otherwise
// (each a DIVERGENCES row in scanner-equivalence.test.ts): it does not see the tag, and it calls the chained
// prepare checked.
test('V-6 step 3: where the tree reads more exactly than the hand scanner (design J8, J9)', () => {
  // A template tagged through a non-null assertion is a tagged template.
  assert.deepEqual(tree('db.all!`SELECT 1`').sqlMisuses, [{ line: 1, otherTag: true }])
  // J06's checked shape is the whole body of the arrow: a call on its result is not that shape.
  assert.deepEqual(tree('(checkedSql: string) => d.prepare(checkedSql).run()').calls, [{ line: 1, name: 'prepare', arg: null, checked: false }])
})

// V-6 step 4, review P3-1: the keyword search once started at the declaration's first position, inside its
// decorators, so `@d({ import: 0 }, import('./evil.ts')) import { a } from './a.ts'` read only ./a.ts. A decorated
// import or export declaration is now refused at its own keyword, and a decorator's `import` is read as its own.
test('V-6 step 4: a decorated import or export declaration is refused (review P3-1)', () => {
  // The review's shape: the object key `import` fails first, as in the hand scanner; ./evil.ts is never dropped.
  refused("@d({ import: 0 }, import('./evil.ts')) import { a } from './a.ts'", 1, 'unrecognised import')
  // The hand scanner read both of these (DIVERGENCES rows).
  refused("@d(import('./evil.ts'))\nimport { a } from './a.ts'", 2, 'unrecognised import')
  refused("@d\nexport * from './x.ts'", 2, 'unrecognised import or export')
})

test('V-6 step 4: a keyword the tree classified that the walk never reaches fails closed (review P3-1)', () => {
  // import './a.ts' (line 1) and import('./b.ts') (line 2), as tokensOf gives them, with each token's start.
  const located: Located = {
    tokens: [
      { type: 'identifier', value: 'import', line: 1 },
      { type: 'string', value: './a.ts', line: 1 },
      { type: 'identifier', value: 'import', line: 2 },
      { type: 'punctuation', value: '(', line: 2 },
      { type: 'string', value: './b.ts', line: 2 },
      { type: 'punctuation', value: ')', line: 2 },
    ],
    starts: [0, 7, 16, 22, 23, 31],
  }
  const keywords = (skip: number): Map<number, Keyword> => new Map<number, Keyword>([
    [0, { ref: { specifier: './a.ts', line: 1, typeOnly: false, kind: 'side-effect' }, skip }],
    [16, { ref: { specifier: './b.ts', line: 2, typeOnly: false, kind: 'dynamic' }, skip: 16 }],
  ])
  assert.deepEqual(refsOf('f.ts', located, keywords(15)).map((ref) => ref.specifier), ['./a.ts', './b.ts'])
  // A skip that runs past the second keyword (as the decorator's range once did) would drop ./b.ts: refused there.
  importErrorAt(() => refsOf('f.ts', located, keywords(32)), 2, /^f\.ts:2: unrecognised import$/)
})

// V-6 step 4, issue #144 and review P3-2: the last dot of a spread is not a member access, so an import or require
// after it is read; the hand scanner took it for a property and read nothing (DIVERGENCES rows).
test('V-6 step 4: an import or require after a spread is read, not taken for a property (#144)', () => {
  assert.deepEqual(tree("const m = { ...import('./x.ts') }").refs, [{ specifier: './x.ts', line: 1, typeOnly: false, kind: 'dynamic' }])
  refused('const a = 1\nconst m = { ...require(x) }', 2, 'require is not allowed')
  refused('const m = [...import(name)]', 1, 'non-literal dynamic import')
  // A property is still a property, after "." and after "?.".
  assert.deepEqual(tree('const m = { ...a.import, ...b?.require(x) }').refs, [])
})
