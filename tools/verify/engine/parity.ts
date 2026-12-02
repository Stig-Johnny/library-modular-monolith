import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { group } from '../checked.ts'
import { scanFailure } from '../gate.ts'
import { tokenize } from '../imports.ts'
import type { Token } from '../scanned.ts'
import type { LibraryConfig } from './config.ts'
import { codeView } from './dotnet-code.ts'
import { filesUnder, plainString } from './dotnet-extraction.ts'

/** A parity finding: `rule` is the id in tools/verify/rules.ts (D52); `text` starts with the Node file and line it is about, relative to the repository, where it has one. */
export type ParityViolation = { rule: string; text: string }

export type ParityResult = {
  violations: ParityViolation[]
  /** test(...) calls whose title is computed (a template literal), which no C# name can be compared with. */
  skipped: number
}

// The Node tokenizer refuses these (imports.ts tokenize); a test may hold one on purpose, in a string. Each becomes
// its \u{...} escape, which a string reads back as the same character.
const NOT_TOKENIZABLE = /[^\t\n\x20-\x7e]/gu

// The C# literal after `DisplayName =` in the code view (a `0`), then the end of the argument: a
// concatenation or a call there makes the name computed.
const DISPLAY_NAME = /\bDisplayName\s*=\s*(?=0\s*[,)])/g

// #97: a port contract names its tests `${name}: <text>` and C# uses <text>. Read the one-line form
// with one placeholder and plain text. Count all other computed titles as skipped.
const CONTRACT_TITLE = /\btest\(`\$\{[A-Za-z_$][A-Za-z0-9_$]*\}: ([^`$\\]+)`\s*,/

// P9-6 review R6: node:test forms this gate does not read as a title. Today every Node test file imports
// exactly `import test from 'node:test'` and calls test(...) only, so each other form is refused.
const OTHER_TEST_CALLS: ReadonlySet<string> = new Set(['describe', 'it', 'suite'])

export type NodeTitles = {
  titles: Array<{ title: string; line: number }>
  /** test(...) calls with a computed title. */
  skipped: number
  /** Test forms the gate cannot read, each a violation. */
  unreadable: Array<{ line: number; form: string }>
}

function isPunctuation(token: Token | undefined, value: string): boolean {
  return token?.type === 'punctuation' && token.value === value
}

/** Is the string token at `index` the module of exactly `import test from 'node:test'`? */
function isTestImport(tokens: readonly Token[], index: number): boolean {
  const [keyword, binding, from] = [tokens[index - 3], tokens[index - 2], tokens[index - 1]]
  return keyword?.type === 'identifier' && keyword.value === 'import' && binding?.type === 'identifier' &&
    binding.value === 'test' && from?.type === 'identifier' && from.value === 'from'
}

/** The literal titles of one Node file's test(...) calls, the computed ones counted, and every unreadable form. */
export function nodeTitles(source: string, file: string): NodeTitles {
  const escaped = source.replace(NOT_TOKENIZABLE, (char) => `\\u{${(char.codePointAt(0) ?? 0).toString(16)}}`)
  const tokens = tokenize(escaped, file)
  const found: NodeTitles = { titles: [], skipped: 0, unreadable: [] }
  const lines = source.split('\n')
  tokens.forEach((token, index) => {
    const next = tokens[index + 1]
    const literal = tokens[index + 2]?.type === 'string'
    if (token.type === 'string') {
      if (token.value === 'node:test' && !isTestImport(tokens, index)) {
        found.unreadable.push({ line: token.line, form: "a node:test import other than import test from 'node:test'" })
      }
      return
    }
    if (token.type !== 'identifier') return
    if (isPunctuation(tokens[index - 1], '.')) {
      // `pattern.test(x)` is a method; `t.test('...')` is a subtest the gate would not compare.
      if (token.value === 'test' && isPunctuation(next, '(') && literal) found.unreadable.push({ line: token.line, form: ".test('...'), a subtest" })
      return
    }
    if (OTHER_TEST_CALLS.has(token.value) && isPunctuation(next, '(')) {
      found.unreadable.push({ line: token.line, form: `${token.value}(...)` })
      return
    }
    if (token.value !== 'test' || isTestImport(tokens, index + 2)) return
    if (!isPunctuation(next, '(')) {
      // test.skip, test.only, test.todo, or test used as a value (an alias the gate could not follow).
      const member = isPunctuation(next, '.') ? tokens[index + 2] : undefined
      found.unreadable.push({ line: token.line, form: member === undefined ? 'test used as a value' : `test.${member.value}` })
      return
    }
    const title = tokens[index + 2]
    const after = tokens[index + 3]
    const contract = CONTRACT_TITLE.exec(lines[token.line - 1] ?? '')
    if (title?.type === 'string' && (isPunctuation(after, ',') || isPunctuation(after, ')'))) {
      found.titles.push({ title: title.value, line: title.line })
    } else if (contract !== null) {
      found.titles.push({ title: group(contract, 1), line: token.line })
    } else {
      found.skipped += 1
    }
  })
  return found
}

/** The literal DisplayName of each C# test in one file; codeView blanks comments, so a commented-out test has none. */
export function csharpNames(source: string): string[] {
  const names: string[] = []
  for (const match of codeView(source).matchAll(DISPLAY_NAME)) {
    const name = plainString(source, match.index + match[0].length)
    if (name !== null) names.push(name)
  }
  return names
}

/** Every Node test title in `repo` without a C# test of the same name, outside the exceptions. */
export function parityAt(
  repo: string, nodeTests: string, dotnetTests: string, exceptions: ReadonlyArray<{ title: string; reason: string }>,
): ParityResult {
  const nodeDir = path.join(repo, nodeTests)
  const dotnetDir = path.join(repo, dotnetTests)
  const violations: ParityViolation[] = []
  const titles: Array<{ title: string; file: string; line: number }> = []
  let skipped = 0

  // Support files can contain tests too, so every .ts file is read, not only *.test.ts.
  for (const file of existsSync(nodeDir) ? filesUnder(nodeDir, '.ts') : []) {
    const absolute = path.join(nodeDir, file)
    try {
      const found = nodeTitles(readFileSync(absolute, 'utf8'), absolute)
      skipped += found.skipped
      for (const title of found.titles) titles.push({ ...title, file: `${nodeTests}/${file}` })
      for (const form of found.unreadable) {
        violations.push({ rule: 'PARITY-unreadable', text: `${nodeTests}/${file}:${form.line}: a test form the parity gate cannot read: ${form.form}` })
      }
    } catch (error) {
      const failure = scanFailure(error, repo)
      violations.push({ rule: 'PARITY-unreadable', text: `${failure.file}:${failure.line}: cannot read the test titles: ${failure.message}` })
    }
  }

  const names = new Set((existsSync(dotnetDir) ? filesUnder(dotnetDir, '.cs') : [])
    .flatMap((file) => csharpNames(readFileSync(path.join(dotnetDir, file), 'utf8'))))
  const excepted = new Set(exceptions.map((exception) => exception.title))
  for (const title of titles) {
    if (!names.has(title.title) && !excepted.has(title.title)) {
      violations.push({ rule: 'PARITY-missing', text: `${title.file}:${title.line}: no C# test has DisplayName "${title.title}"` })
    }
  }

  const nodeTitleSet = new Set(titles.map((title) => title.title))
  for (const exception of exceptions) {
    if (!nodeTitleSet.has(exception.title)) {
      violations.push({ rule: 'PARITY-exception', text: `exception "${exception.title}" matches no Node test: remove it from PARITY_EXCEPTIONS` })
    } else if (names.has(exception.title)) {
      violations.push({ rule: 'PARITY-exception', text: `exception "${exception.title}" has a C# test: remove it from PARITY_EXCEPTIONS` })
    }
  }
  return { violations, skipped }
}

export function configuredParity(config: LibraryConfig, exceptions: ReadonlyArray<{ title: string; reason: string }>) {
  const { nodeTests, dotnet, dotnetTests } = config.roots
  return (repo: string): ParityResult => parityAt(repo, nodeTests, path.join(dotnet, dotnetTests), exceptions)
}
