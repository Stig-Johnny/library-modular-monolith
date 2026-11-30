// V-6 step 2 (D52, D53): the parser's token stream (source.ts tokensOf) is the hand lexer's (imports.ts tokenize)
// on every file the gates read, every fixture and every inline source in imports.test.ts, and G6 finds the same
// clones and fingerprints from either. Nothing is switched: the hand lexer stays the gates' source of truth until
// step 4. A difference fails unless DIVERGENCES lists it, with the reason the parser's result is the right one.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { findClones, loadCloneExceptions } from './g6-clones.ts'
import { ImportError, tokenize, type Token } from './imports.ts'
import { parse, tokensOf } from './source.ts'

const verifyDir = import.meta.dirname
const repo = path.join(verifyDir, '../..')

type Read = (text: string, file: string) => Token[]

/** The hand lexer: what every gate reads today. */
const lexed: Read = (text, file) => tokenize(text, file).tokens

/** The parser's path: parse (fail closed on any diagnostic), then the AST-guided scanner. */
const parsed: Read = (text, file) => tokensOf(parse(text, file))

/** One input: `name` is the key DIVERGENCES uses, `file` the name each path is given. */
type Input = { name: string; file: string; text: string }

/** What one path made of one input: its tokens, or the line and message of its ImportError. */
type Verdict = 'tokens' | { line: number; message: string }

/**
 * Message rule: the hand lexer refuses a file it cannot read as "cannot analyse file" (once with a hint about a
 * "/" before a quote), the parser as "cannot analyse file: <its diagnostic>" (step 1). Both compare as "cannot
 * analyse file", at the line each names. Every other message (a character outside ASCII, a backslash in code) is
 * compared exactly.
 */
function outcomeOf(read: Read, input: Input): { verdict: Verdict; tokens: Token[] } {
  try {
    return { verdict: 'tokens', tokens: read(input.text, input.file) }
  } catch (error) {
    if (!(error instanceof ImportError)) throw error
    const message = error.message.slice(`${error.file}:${error.line}: `.length)
    const verdict = { line: error.line, message: message.startsWith('cannot analyse file') ? 'cannot analyse file' : message }
    return { verdict, tokens: [] }
  }
}

/**
 * Every input where the two paths differ on purpose. Keep it as small as possible: each row says why the parser's
 * result is the right one, and every row must still match an input.
 */
const DIVERGENCES: ReadonlyArray<{ input: string; old: Verdict; new: Verdict; why: string }> = [
  {
    input: 'tools/verify/fixtures/g8/bad/checks/fs-checks.ts',
    old: 'tokens',
    new: { line: 18, message: 'cannot analyse file' },
    why: "line 18, import { y } 'node:fs', has no from, so it is not TypeScript: the hand lexer tokenizes any text " +
      'and leaves the line to G8 rule 5, the parser refuses the file. The line belongs in a fixture of its own (step 3/4).',
  },
  {
    input: 'imports.test.ts:220',
    old: 'tokens',
    new: { line: 2, message: 'cannot analyse file' },
    why: "'import foo bar' is not TypeScript: the hand lexer leaves it to the import matcher, which refuses it at " +
      'line 2 (unrecognised import); the parser refuses it while parsing, at the same line.',
  },
  {
    input: 'imports.test.ts:437',
    old: { line: 1, message: 'cannot analyse file' },
    new: 'tokens',
    why: 'in if (ok) /"/.test(s) the "/" after ")" starts a regular expression: the hand lexer guesses division ' +
      'and refuses the quote after it, the parser knows (design section 2, J2; step 4 changes this expectation).',
  },
  {
    input: 'imports.test.ts:474',
    old: 'tokens',
    new: { line: 7, message: 'cannot analyse file' },
    why: "no semicolon ends line 6 (d['prepare']('SELECT 4')), so line 7's ( continues it as a call and " +
      '(checkedSql: string) is no argument list: the input is not TypeScript. The hand lexer does not parse; step 3 ' +
      'adds the semicolons to that test input.',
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

/** The callees in imports.test.ts whose first argument is a source text. */
const SOURCE_CALLEES = new Set(['scanImports', 'scanSource', 'names'])

/**
 * Every inline source in imports.test.ts, found mechanically on the hand lexer's tokens of that file: a string
 * passed straight to scanImports, scanSource or names, and every [string, ...].join(string). Each is named by the
 * line of its first string.
 */
function inlineSources(): Input[] {
  const file = path.join(verifyDir, 'imports.test.ts')
  const tokens = lexed(readFileSync(file, 'utf8'), file)
  const inputs: Input[] = []
  const add = (line: number, text: string): void => {
    inputs.push({ name: `imports.test.ts:${line}`, file: 'f.ts', text })
  }
  for (const [index, token] of tokens.entries()) {
    const argument = tokens[index + 2]
    if (token.type === 'identifier' && SOURCE_CALLEES.has(token.value) && isPunctuation(tokens[index + 1], '(') && argument?.type === 'string') {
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

function verdictText(verdict: Verdict): string {
  return verdict === 'tokens' ? 'tokens' : `line ${verdict.line}: ${verdict.message}`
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

test('V-6 step 2: the corpus and the inline sources are all found', () => {
  for (const { group, inputs } of corpusFiles()) assert.ok(inputs.length > 0, `no ${group} file found`)
  // 26 strings passed to scanImports, scanSource or names, and 10 joined arrays (imports.test.ts today).
  assert.equal(inlineSources().length, 36)
})

test("V-6 step 2: the parser gives the hand lexer's tokens, or the same refusal, for every input", () => {
  const inputs = [...corpusFiles().flatMap(({ inputs }) => inputs), ...inlineSources()]
  const used = new Set<string>()
  const differences: string[] = []
  for (const input of inputs) {
    const old = outcomeOf(lexed, input)
    const fresh = outcomeOf(parsed, input)
    const [lexer, parser] = [verdictText(old.verdict), verdictText(fresh.verdict)]
    const row = DIVERGENCES.find((divergence) => divergence.input === input.name)
    if (row !== undefined) {
      used.add(input.name)
      if (lexer !== verdictText(row.old) || parser !== verdictText(row.new)) {
        differences.push(`${input.name}: hand lexer ${lexer}, parser ${parser}, but DIVERGENCES says ${verdictText(row.old)} and ${verdictText(row.new)}`)
      }
      continue
    }
    if (lexer !== parser) {
      differences.push(`${input.name}: hand lexer ${lexer}, parser ${parser}`)
      continue
    }
    const difference = firstDifference(old.tokens, fresh.tokens)
    if (difference !== null) differences.push(`${input.name}: ${difference}`)
  }
  assert.deepEqual(differences, [])
  assert.deepEqual(DIVERGENCES.map((row) => row.input).filter((name) => !used.has(name)), [], 'a DIVERGENCES row matches no input')
})

test('V-6 step 2: G6 finds the same clones and fingerprints from either token stream', () => {
  // The roots all.ts gives G6 (repositoryStandards).
  const roots = [path.join(repo, 'apps/node/src'), verifyDir]
  const clones = findClones(roots, repo, parsed)
  assert.deepEqual(clones, findClones(roots, repo))
  // Every waived clone is still found, by its fingerprint, from the parser's stream.
  const exceptions = loadCloneExceptions(path.join(verifyDir, 'duplicates-baseline.json'))
  assert.ok(exceptions.length > 0)
  const lost = exceptions.filter((exception) => !clones.some((clone) => clone.fingerprint === exception.fingerprint))
  assert.deepEqual(lost.map((exception) => exception.fingerprint), [])
  for (const name of readdirSync(path.join(verifyDir, 'fixtures/g6')).sort()) {
    const root = path.join(verifyDir, 'fixtures/g6', name)
    assert.deepEqual(findClones([root], root, parsed), findClones([root], root), name)
  }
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
  const fingerprints = (read: Read): string[] => findClones([root], root, read).map((clone) => clone.fingerprint)
  const changed: Read = (source, name) =>
    parsed(source, name).map((token) => (token.type === 'identifier' && token.value === 'if' ? { ...token, value: 'while' } : token))
  assert.deepEqual(fingerprints(parsed), fingerprints(lexed))
  assert.equal(fingerprints(changed).length, 1)
  assert.throws(() => assert.deepEqual(fingerprints(changed), fingerprints(lexed)))
})
