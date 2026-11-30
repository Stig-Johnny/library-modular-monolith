// V-6 (D52, D53): the hand scanner against the parser's path. Since step 4 every gate reads through the parser
// (imports.ts tokenize and scanSource, which call source.ts), and the hand lexer and matchers are kept, unchanged,
// only for this test (imports-legacy.ts). Step 2: the token streams are the same, and G6 finds the same clones and
// fingerprints from either. Step 3: what each reads from a file (scanSource's results) is the same, and G1-G4 and
// the actual model come out the same from either. Each runs on every file the gates read, every fixture, and every
// inline source in imports.test.ts and source.test.ts. A difference fails unless DIVERGENCES (per input) or
// GATE_DIVERGENCES (per project and gate) lists it, with the reason the parser's result is the right one.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { extractActual, renderActual } from './extract.ts'
import { checkModules } from './g1-modules.ts'
import { checkLayers } from './g2-layers.ts'
import { checkEvents } from './g3-events.ts'
import { checkData } from './g4-data.ts'
import { findClones, loadCloneExceptions } from './g6-clones.ts'
import { parserReader, type SourceReader, type Violation } from './gate.ts'
import { scanSource, tokenize } from './imports.ts'
import { scanSource as handScanSource, tokenize as handTokenize } from './imports-legacy.ts'
import { ImportError, type Scanned, type Token } from './scanned.ts'

const verifyDir = import.meta.dirname
const repo = path.join(verifyDir, '../..')
const contractsDir = path.join(repo, 'docs/architecture')

type Read<Result> = (text: string, file: string) => Result

/** The hand lexer (imports-legacy.ts): what every gate read until step 4. */
const lexed: Read<Token[]> = (text, file) => handTokenize(text, file).tokens

/** The parser's path, as the gates read it: parse (fail closed on any diagnostic), then the AST-guided scanner. */
const parsed: Read<Token[]> = tokenize

/** The hand scanner's results (imports-legacy.ts scanSource). */
const handScanned: Read<Scanned> = handScanSource

/** The parser's path to scanSource's results, as the gates read them: parse, then read the syntax tree. */
const treeScanned: Read<Scanned> = scanSource

/** The hand scanner as a gate reader (the gates' default is the parser's, gate.ts parserReader). */
const handReader: SourceReader = { scan: handScanned, tokens: lexed }

/** One input: `name` is the key DIVERGENCES uses, `file` the name each path is given. */
type Input = { name: string; file: string; text: string }

/** What one path made of one input: a result ('read'), or the line and message of its ImportError. */
type Verdict = 'read' | { line: number; message: string }

/**
 * Message rule: the hand scanner refuses a file it cannot read as "cannot analyse file" (once with a hint about a
 * "/" before a quote), the parser as "cannot analyse file: <its diagnostic>" (step 1). Both compare as "cannot
 * analyse file", at the line each names. Every other message (a character outside ASCII, a backslash in code, an
 * import the reader refuses) is compared exactly.
 */
function outcomeOf<Result>(read: Read<Result>, input: Input): { verdict: Verdict; result: Result | null } {
  try {
    return { verdict: 'read', result: read(input.text, input.file) }
  } catch (error) {
    if (!(error instanceof ImportError)) throw error
    const message = error.message.slice(`${error.file}:${error.line}: `.length)
    const verdict = { line: error.line, message: message.startsWith('cannot analyse file') ? 'cannot analyse file' : message }
    return { verdict, result: null }
  }
}

/** One input where the two paths differ on purpose, for the tokens and for scanSource's results. */
type Divergence = {
  input: string
  tokens: [Verdict, Verdict]
  scan: [Verdict, Verdict]
  /** When both paths read the input: the only fields of scanSource's results that differ (none when left out). */
  fields?: ReadonlyArray<keyof Scanned>
  why: string
}

/**
 * Every input where the two paths differ on purpose, each verdict as [hand scanner, parser]. Keep it as small as
 * possible: each row says why the parser's result is the right one, and every row must still match an input. Where
 * both read the input, the tokens must still be equal and exactly the fields the row names may differ.
 */
const DIVERGENCES: ReadonlyArray<Divergence> = [
  {
    input: 'tools/verify/fixtures/g8/unread/checks/import-checks.ts',
    tokens: ['read', { line: 1, message: 'cannot analyse file' }],
    scan: [{ line: 1, message: 'unrecognised import' }, { line: 1, message: 'cannot analyse file' }],
    why: "import { y } 'node:fs' has no from, so it is not TypeScript: the hand lexer tokenizes any text (G8 rule 5 " +
      'then reports the import it cannot read, and scanSource refuses it as unrecognised), the parser refuses the ' +
      'file at the same line. Step 3 moved the line here from g8/bad/checks/fs-checks.ts, whose other findings ' +
      'then no longer depend on it.',
  },
  {
    input: 'imports.test.ts:440',
    tokens: [{ line: 1, message: 'cannot analyse file' }, 'read'],
    scan: [{ line: 1, message: 'cannot analyse file' }, 'read'],
    why: 'in if (ok) /"/.test(s) the "/" after ")" starts a regular expression: the hand lexer guesses division ' +
      'and refuses the quote after it, the parser knows (design section 2, J2). Since step 4 imports.test.ts ' +
      'expects the parser\'s result: the regex hazard and the dynamic import.',
  },
  {
    input: 'source.test.ts:179',
    tokens: ['read', 'read'],
    scan: ['read', 'read'],
    fields: ['sqlMisuses'],
    why: 'db.all!`SELECT 1` is a tagged template whose tag is a non-null assertion: the hand scanner sees "!" before ' +
      'the backtick and no tag, the tree sees the tag and reports a misuse (design J8).',
  },
  {
    input: 'source.test.ts:181',
    tokens: ['read', 'read'],
    scan: ['read', 'read'],
    fields: ['calls'],
    why: "J06's checked shape is an arrow whose whole body is <db>.prepare(checkedSql); the hand scanner's token " +
      'window also accepts a call on its result (.run()), the tree does not (design J9).',
  },
  {
    input: 'source.test.ts:191',
    tokens: ['read', 'read'],
    scan: ['read', { line: 2, message: 'unrecognised import' }],
    why: 'review P3-1: an import declaration with a decorator is not TypeScript the gates accept (tsc reports it, ' +
      'the parser does not), so the tree reader refuses it at its keyword; the hand scanner read the decorator\'s ' +
      'import(...) and the declaration as if the decorator were not there.',
  },
  {
    input: 'source.test.ts:192',
    tokens: ['read', 'read'],
    scan: ['read', { line: 2, message: 'unrecognised import or export' }],
    why: 'review P3-1: the same for a decorated export declaration, refused in the hand scanner\'s words for an ' +
      'export it does not know.',
  },
  {
    input: 'source.test.ts:220',
    tokens: ['read', 'read'],
    scan: ['read', 'read'],
    fields: ['refs'],
    why: '#144: { ...import(\'./x.ts\') } loads ./x.ts. The hand scanner took the spread\'s last dot for a member ' +
      'access and dropped the edge; the parser\'s path reads the dynamic import.',
  },
  {
    input: 'source.test.ts:221',
    tokens: ['read', 'read'],
    scan: ['read', { line: 2, message: 'require is not allowed' }],
    why: '#144: { ...require(x) } calls require; the hand scanner took it for a property, the parser\'s path ' +
      'refuses it as every other require(.',
  },
  {
    input: 'source.test.ts:222',
    tokens: ['read', 'read'],
    scan: ['read', { line: 1, message: 'non-literal dynamic import' }],
    why: '#144: [...import(name)] loads a module the gate cannot name; the hand scanner took it for a property.',
  },
  {
    input: 'tools/verify/fixtures/g1/spread-import-edge/src/catalogue/index.ts',
    tokens: ['read', 'read'],
    scan: ['read', 'read'],
    fields: ['refs'],
    why: '#144, as G1 meets it: the dynamic import after a spread is an edge catalogue -> lending, which the hand ' +
      'scanner missed (GATE_DIVERGENCES has the gates it changes).',
  },
  {
    input: 'tools/verify/fixtures/g1/spread-require/src/catalogue/index.ts',
    tokens: ['read', 'read'],
    scan: ['read', { line: 1, message: 'require is not allowed' }],
    why: '#144, as G1 meets it: require( after a spread, which the hand scanner let through.',
  },
]

/**
 * Every project and gate whose output differs on purpose between the hand scanner and the parser's path, each a
 * project (relative to the repository) and the GATES names that differ there; every other gate there must agree.
 */
const GATE_DIVERGENCES: ReadonlyArray<{ project: string; gates: readonly string[]; why: string }> = [
  {
    project: 'tools/verify/fixtures/g1/spread-import-edge/src',
    gates: ['G1 checkModules', 'actual model'],
    why: '#144: the parser\'s path sees the edge catalogue -> lending, so G1 reports it and the actual model draws ' +
      'it; G2 does not check a face\'s imports, and G3 and G4 do not read edges.',
  },
  {
    project: 'tools/verify/fixtures/g1/spread-require/src',
    gates: ['G1 checkModules', 'G2 checkLayers', 'G4 checkData', 'actual model'],
    why: '#144: the parser\'s path refuses the require(, so each gate that builds the import graph reports its scan ' +
      'rule and the actual model is not drawn; G3 reads only the manifests.',
  },
]

// G8 reads a test file with each character outside ASCII and LF as '?' (g8-standards.ts load); the parity gate
// with each as its \u{...} escape (test-parity.ts nodeTitles).
const NOT_ASCII = /[^\t\n\x20-\x7e]/g
const NOT_ASCII_CODE_POINTS = /[^\t\n\x20-\x7e]/gu

/** Every .ts file under root, absolute and sorted, leaving out the top-level folders named in skip. */
function typeScriptFiles(root: string, skip: readonly string[] = []): string[] {
  return readdirSync(root, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => !skip.includes(path.relative(root, file).split(path.sep)[0] ?? ''))
    .sort()
}

/** The corpus of design section 4: each file as the gates read it. */
function corpusFiles(): { group: string; inputs: Input[] }[] {
  const read = (file: string, label = '', text = readFileSync(file, 'utf8')): Input =>
    ({ name: `${path.relative(repo, file).split(path.sep).join('/')}${label}`, file, text })
  const tests = typeScriptFiles(path.join(repo, 'apps/node/test')).flatMap((file) => {
    const text = readFileSync(file, 'utf8')
    const escaped = text.replace(NOT_ASCII_CODE_POINTS, (character) => `\\u{${(character.codePointAt(0) ?? 0).toString(16)}}`)
    return [read(file, ' (as G8 reads it)', text.replace(NOT_ASCII, '?')), read(file, ' (as the parity gate reads it)', escaped)]
  })
  return [
    { group: 'apps/node/src', inputs: typeScriptFiles(path.join(repo, 'apps/node/src')).map((file) => read(file)) },
    { group: 'apps/node/test', inputs: tests },
    // types/ holds declaration files: no gate tokenizes them, and parse() refuses them by design (addendum 6.11).
    { group: 'tools/verify', inputs: typeScriptFiles(verifyDir, ['fixtures', 'types']).map((file) => read(file)) },
    { group: 'tools/verify/fixtures', inputs: typeScriptFiles(path.join(verifyDir, 'fixtures')).map((file) => read(file)) },
  ]
}

function isPunctuation(token: Token | undefined, value: string): boolean {
  return token?.type === 'punctuation' && token.value === value
}

/** The test files whose inline sources are inputs, each with the callees whose first argument is a source text. */
const INLINE: ReadonlyArray<[string, ReadonlySet<string>]> = [
  ['imports.test.ts', new Set(['scanImports', 'scanSource', 'names'])],
  ['source.test.ts', new Set(['tree', 'refused'])],
]

/**
 * Every inline source in one test file, found mechanically on the hand lexer's tokens of that file: a string
 * passed straight to one of its callees, and every [string, ...].join(string). Each is named by the file and the
 * line of its first string.
 */
function inlineSourcesOf(name: string, callees: ReadonlySet<string>): Input[] {
  const file = path.join(verifyDir, name)
  const tokens = lexed(readFileSync(file, 'utf8'), file)
  const inputs: Input[] = []
  const add = (line: number, text: string): void => {
    inputs.push({ name: `${name}:${line}`, file: 'f.ts', text })
  }
  for (const [index, token] of tokens.entries()) {
    const argument = tokens[index + 2]
    if (token.type === 'identifier' && callees.has(token.value) && isPunctuation(tokens[index + 1], '(') && argument?.type === 'string') {
      add(argument.line, argument.value)
    }
    if (!isPunctuation(token, '[')) continue
    const parts: Token[] = []
    let at = index + 1
    for (let part = tokens[at]; part?.type === 'string'; part = tokens[at]) {
      parts.push(part)
      at += isPunctuation(tokens[at + 1], ',') ? 2 : 1
    }
    const [first] = parts
    const join = tokens[at + 2]
    const joiner = tokens[at + 4]
    if (
      first !== undefined && isPunctuation(tokens[at], ']') && isPunctuation(tokens[at + 1], '.') &&
      join?.type === 'identifier' && join.value === 'join' && isPunctuation(tokens[at + 3], '(') &&
      joiner?.type === 'string' && isPunctuation(tokens[at + 5], ')')
    ) {
      add(first.line, parts.map((part) => part.value).join(joiner.value))
    }
  }
  return inputs
}

/** The inline sources of every INLINE test file. */
function inlineSources(): Input[] {
  return INLINE.flatMap(([name, callees]) => inlineSourcesOf(name, callees))
}

/** Every input: the corpus files and the inline sources. */
function allInputs(): Input[] {
  return [...corpusFiles().flatMap(({ inputs }) => inputs), ...inlineSources()]
}

function verdictText(verdict: Verdict): string {
  return verdict === 'read' ? 'read' : `line ${verdict.line}: ${verdict.message}`
}

function tokenText(token: Token | undefined): string {
  return token === undefined ? 'no token' : `${token.type} ${JSON.stringify(token.value)} line ${token.line}`
}

/** The first token where two streams differ, or null when they are equal. */
function firstDifference(left: Token[], right: Token[]): string | null {
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const [a, b] = [tokenText(left[index]), tokenText(right[index])]
    if (a !== b) return `token ${index}: hand lexer ${a}, parser ${b}`
  }
  return null
}

function isDeepEqual(left: unknown, right: unknown): boolean {
  try {
    assert.deepEqual(left, right)
    return true
  } catch {
    return false
  }
}

const SCANNED_FIELDS = ['refs', 'hazards', 'sqlTemplates', 'sqlMisuses', 'calls'] as const

/** The fields of scanSource's results where the two paths differ, in SCANNED_FIELDS order. */
function scanFields(left: Scanned, right: Scanned): string[] {
  return SCANNED_FIELDS.filter((name) => !isDeepEqual(left[name], right[name]))
}

/** The first of scanSource's results where the two paths differ, or null when all are deep-equal. */
function scanDifference(left: Scanned, right: Scanned): string | null {
  const field = SCANNED_FIELDS.find((name) => !isDeepEqual(left[name], right[name]))
  if (field === undefined) return null
  return `${field}: hand scanner ${JSON.stringify(left[field]).slice(0, 400)}, parser ${JSON.stringify(right[field]).slice(0, 400)}`
}

/** The token streams as one field: ['tokens'] when they differ. */
function tokenFields(left: Token[], right: Token[]): string[] {
  return firstDifference(left, right) === null ? [] : ['tokens']
}

/**
 * Every difference between the hand path and the parser's path over all inputs, each as a line, and every
 * DIVERGENCES row that matched no input. `check` picks the row's column; `fieldsOf` names what differs where a
 * row's input is read by both.
 */
function compareAll<Result>(
  check: 'tokens' | 'scan',
  hand: Read<Result>,
  parser: Read<Result>,
  differ: (left: Result, right: Result) => string | null,
  fieldsOf: (left: Result, right: Result) => string[],
): string[] {
  const used = new Set<string>()
  const differences: string[] = []
  for (const input of allInputs()) {
    const old = outcomeOf(hand, input)
    const fresh = outcomeOf(parser, input)
    const [handText, parserText] = [verdictText(old.verdict), verdictText(fresh.verdict)]
    const row = DIVERGENCES.find((divergence) => divergence.input === input.name)
    if (row !== undefined) {
      used.add(input.name)
      const [rowHand, rowParser] = row[check]
      if (handText !== verdictText(rowHand) || parserText !== verdictText(rowParser)) {
        differences.push(`${input.name}: hand ${handText}, parser ${parserText}, but DIVERGENCES says ${verdictText(rowHand)} and ${verdictText(rowParser)}`)
      } else if (old.result !== null && fresh.result !== null) {
        // Both read it: exactly the fields the row names differ (the tokens never).
        const expected = (check === 'scan' ? row.fields ?? [] : []).join(', ')
        const actual = fieldsOf(old.result, fresh.result).join(', ')
        if (actual !== expected) differences.push(`${input.name}: ${actual || 'nothing'} differs, but DIVERGENCES says ${expected || 'nothing'}`)
      }
      continue
    }
    if (handText !== parserText) {
      differences.push(`${input.name}: hand ${handText}, parser ${parserText}`)
      continue
    }
    const difference = old.result === null || fresh.result === null ? null : differ(old.result, fresh.result)
    if (difference !== null) differences.push(`${input.name}: ${difference}`)
  }
  const unused = DIVERGENCES.map((row) => row.input).filter((name) => !used.has(name))
  return [...differences, ...unused.map((name) => `DIVERGENCES row ${name} matches no input`)]
}

test('V-6 step 2: the corpus and the inline sources are all found', () => {
  for (const { group, inputs } of corpusFiles()) assert.ok(inputs.length > 0, `no ${group} file found`)
  // imports.test.ts: 26 strings passed to scanImports, scanSource or names, and 10 joined arrays; source.test.ts
  // (step 4): 32 strings passed to tree or refused.
  assert.deepEqual(INLINE.map(([name, callees]) => inlineSourcesOf(name, callees).length), [36, 32])
})

test("V-6 step 2: the parser gives the hand lexer's tokens, or the same refusal, for every input", () => {
  assert.deepEqual(compareAll('tokens', lexed, parsed, firstDifference, tokenFields), [])
})

test("V-6 step 3: the syntax tree gives scanSource's results, or the same refusal, for every input", () => {
  assert.deepEqual(compareAll('scan', handScanned, treeScanned, scanDifference, scanFields), [])
})

test('V-6 step 2: G6 finds the same clones and fingerprints from either token stream', () => {
  // The roots all.ts gives G6 (repositoryStandards).
  const roots = [path.join(repo, 'apps/node/src'), verifyDir]
  const clones = findClones(roots, repo)
  assert.deepEqual(clones, findClones(roots, repo, lexed))
  // Every waived clone is still found, by its fingerprint, from the parser's stream.
  const exceptions = loadCloneExceptions(path.join(verifyDir, 'duplicates-baseline.json'))
  assert.ok(exceptions.length > 0)
  const lost = exceptions.filter((exception) => !clones.some((clone) => clone.fingerprint === exception.fingerprint))
  assert.deepEqual(lost.map((exception) => exception.fingerprint), [])
  for (const name of readdirSync(path.join(verifyDir, 'fixtures/g6')).sort()) {
    const root = path.join(verifyDir, 'fixtures/g6', name)
    assert.deepEqual(findClones([root], root), findClones([root], root, lexed), name)
  }
})

/** The source folders the gate-level comparison runs on: the real src and every fixture project's src. */
function projects(): string[] {
  const fixtures = readdirSync(path.join(verifyDir, 'fixtures'), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isDirectory() && entry.name === 'src')
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort()
  return [path.join(repo, 'apps/node/src'), ...fixtures]
}

/** A scan refusal reads "cannot analyse file" from either path (the message rule above). */
function messageRule(message: string): string {
  const at = message.indexOf('cannot analyse file')
  return at === -1 ? message : `${message.slice(0, at)}cannot analyse file`
}

/** What one gate run gave, as text to compare: its violations, or the error it threw. */
function gateOutput(run: () => Violation[] | string): string {
  try {
    const output = run()
    if (typeof output === 'string') return output
    return JSON.stringify(output.map((violation) => ({ ...violation, message: messageRule(violation.message) })), null, 1)
  } catch (error) {
    return `threw ${messageRule(error instanceof Error ? error.message : String(error))}`
  }
}

/** Each gate run on one project with a reader (undefined: the gate's default, the parser's reader). */
const GATES: ReadonlyArray<[string, (srcDir: string, reader: SourceReader | undefined) => Violation[] | string]> = [
  ['G1 checkModules', (srcDir, reader) => checkModules(srcDir, contractsDir, reader)],
  ['G2 checkLayers', (srcDir, reader) => checkLayers(srcDir, contractsDir, reader)],
  ['G3 checkEvents', (srcDir, reader) => checkEvents(srcDir, contractsDir, reader)],
  ['G4 checkData', (srcDir, reader) => checkData(srcDir, contractsDir, reader)],
  ['actual model', (srcDir, reader) => renderActual(extractActual(srcDir, contractsDir, reader), undefined)],
]

/**
 * Every gate output that differs between the hand scanner and `reader` (undefined: the gates' default, the parser's
 * path), over every project: `key` is the project and the gate, as GATE_DIVERGENCES names them.
 */
function gateDifferences(reader: SourceReader | undefined): Array<{ key: string; text: string }> {
  const differences: Array<{ key: string; text: string }> = []
  for (const srcDir of projects()) {
    for (const [name, run] of GATES) {
      const hand = gateOutput(() => run(srcDir, handReader))
      const tree = gateOutput(() => run(srcDir, reader))
      const key = `${path.relative(repo, srcDir).split(path.sep).join('/')} ${name}`
      if (hand !== tree) differences.push({ key, text: `${key}:\nhand scanner ${hand}\nparser ${tree}` })
    }
  }
  return differences
}

test('V-6 steps 3 and 4: G1-G4 and the actual model come out the same from either path, on the real src and every fixture project', () => {
  // About 100 projects: the real src, and every src folder under fixtures (g1 to g4, g8, good, imports, without).
  assert.ok(projects().length > 90)
  const expected = GATE_DIVERGENCES.flatMap((row) => row.gates.map((gate) => `${row.project} ${gate}`))
  const found = gateDifferences(undefined)
  assert.deepEqual(found.filter((difference) => !expected.includes(difference.key)).map((difference) => difference.text), [])
  assert.deepEqual(expected.filter((key) => !found.some((difference) => difference.key === key)), [], 'a GATE_DIVERGENCES row no longer differs')
})

test('V-6 step 2: the comparisons see a dropped token, a moved line and a changed shape (negative controls)', () => {
  const root = path.join(verifyDir, 'fixtures/g6/renamed-copy')
  const file = path.join(root, 'orders.ts')
  const text = readFileSync(file, 'utf8')
  const tokens = parsed(text, file)
  assert.equal(firstDifference(lexed(text, file), tokens), null)
  assert.match(firstDifference(lexed(text, file), tokens.slice(1)) ?? '', /^token 0: /)
  const moved = tokens.map((token, index) => (index === 3 ? { ...token, line: token.line + 1 } : token))
  assert.match(firstDifference(lexed(text, file), moved) ?? '', /^token 3: /)
  const fingerprints = (read: Read<Token[]>): string[] => findClones([root], root, read).map((clone) => clone.fingerprint)
  const changed: Read<Token[]> = (source, name) =>
    parsed(source, name).map((token) => (token.type === 'identifier' && token.value === 'if' ? { ...token, value: 'while' } : token))
  assert.deepEqual(fingerprints(parsed), fingerprints(lexed))
  assert.equal(fingerprints(changed).length, 1)
  assert.throws(() => assert.deepEqual(fingerprints(changed), fingerprints(lexed)))
})

test('V-6 step 3: the comparisons see a dropped ref, a flipped typeOnly and a dropped SQL template (negative controls)', () => {
  const source = [
    "import type { A } from './a.ts'",
    "import { b } from './b.ts'",
    'export const c = (db: { sql(...v: unknown[]): unknown }) => db.sql`SELECT 1`',
  ].join('\n')
  const scanned = treeScanned(source, 'f.ts')
  assert.equal(scanDifference(handScanned(source, 'f.ts'), scanned), null)
  assert.equal(scanned.refs.length, 2)
  assert.equal(scanned.sqlTemplates.length, 1)
  const dropped = { ...scanned, refs: scanned.refs.slice(1) }
  assert.match(scanDifference(handScanned(source, 'f.ts'), dropped) ?? '', /^refs: /)
  const flipped = { ...scanned, refs: scanned.refs.map((ref) => ({ ...ref, typeOnly: !ref.typeOnly })) }
  assert.match(scanDifference(handScanned(source, 'f.ts'), flipped) ?? '', /^refs: /)
  const noSql = { ...scanned, sqlTemplates: [] }
  assert.match(scanDifference(handScanned(source, 'f.ts'), noSql) ?? '', /^sqlTemplates: /)
  // At gate level: a reader that drops every SQL template loses G4's finding on the unknown-table fixture.
  const blind: SourceReader = { ...parserReader, scan: (text, file) => ({ ...treeScanned(text, file), sqlTemplates: [] }) }
  const unknownTable = path.join(verifyDir, 'fixtures/g4/unknown-table/src')
  assert.equal(checkData(unknownTable, contractsDir, blind).length, 0)
  assert.equal(checkData(unknownTable, contractsDir, parserReader).length, 1)
  assert.notEqual(gateOutput(() => checkData(unknownTable, contractsDir, blind)), gateOutput(() => checkData(unknownTable, contractsDir)))
  // Review P3-4: the gate-level comparison itself sees the blinded reader's loss, on that fixture project.
  const blinded = gateDifferences(blind).map((difference) => difference.key)
  assert.ok(blinded.includes('tools/verify/fixtures/g4/unknown-table/src G4 checkData'), blinded.join('\n'))
})
