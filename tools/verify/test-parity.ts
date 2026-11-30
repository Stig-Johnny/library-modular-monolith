// The Node/C# test-name parity gate (P9-6): every Node test has a C# test of the same name, so the port cannot
// drop a scenario without the check saying so. A Node title is the literal first argument of a test(...) call
// in apps/node/test; a C# name is the literal DisplayName of a test in apps/dotnet/tests. A C# name with no
// Node title is fine: some rules exist only in C#. It reads text only and runs nothing.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { codeView } from './dotnet-build-files.ts'
import { filesUnder, plainString } from './dotnet-extract.ts'
import { scanFailure } from './gate.ts'
import { tokenize, type Token } from './imports.ts'

/** Node tests that need no C# test of the same name, each with its reason. An entry that goes stale fails. */
export const PARITY_EXCEPTIONS: ReadonlyArray<{ title: string; reason: string }> = [
  { title: 'the contract databases are closed when done', reason: 'C# closes them in [TestCleanup]' },
  // S-10 reads the data contract, which a C# test cannot parse; the extractor checks Tables.All instead.
  { title: "S-10: commons' table list matches the data contract", reason: 'tools/verify/dotnet-extract.ts checks Tables.All against the data contract' },
]

export type ParityResult = {
  /** Each with the Node file and line it is about, relative to the repository, where it has one. */
  violations: string[]
  /** test(...) calls whose title is computed (a template literal), which no C# name can be compared with. */
  skipped: number
}

// The Node tokenizer refuses these (imports.ts); a test may hold one on purpose, in a string. Each becomes
// its \u{...} escape, which a string reads back as the same character.
const NOT_TOKENIZABLE = /[^\t\n\x20-\x7e]/gu

// The C# literal after `DisplayName =` in the code view (a `0`), then the end of the argument: a
// concatenation or a call there makes the name computed.
const DISPLAY_NAME = /\bDisplayName\s*=\s*(?=0\s*[,)])/g

function isPunctuation(token: Token | undefined, value: string): boolean {
  return token?.type === 'punctuation' && token.value === value
}

/** The literal titles of one Node file's test(...) calls, and how many calls have a computed title. */
export function nodeTitles(source: string, file: string): { titles: Array<{ title: string; line: number }>; skipped: number } {
  const escaped = source.replace(NOT_TOKENIZABLE, (char) => `\\u{${(char.codePointAt(0) ?? 0).toString(16)}}`)
  const { tokens } = tokenize(escaped, file)
  const titles: Array<{ title: string; line: number }> = []
  let skipped = 0
  tokens.forEach((token, index) => {
    if (token.type !== 'identifier' || token.value !== 'test' || !isPunctuation(tokens[index + 1], '(')) return
    // `pattern.test(...)` is a method, not node:test's test.
    if (isPunctuation(tokens[index - 1], '.')) return
    const title = tokens[index + 2]
    const after = tokens[index + 3]
    if (title?.type === 'string' && (isPunctuation(after, ',') || isPunctuation(after, ')'))) {
      titles.push({ title: title.value, line: title.line })
    } else {
      skipped += 1
    }
  })
  return { titles, skipped }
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
export function checkParity(repo: string, exceptions = PARITY_EXCEPTIONS): ParityResult {
  const nodeDir = path.join(repo, 'apps/node/test')
  const dotnetDir = path.join(repo, 'apps/dotnet/tests')
  const violations: string[] = []
  const titles: Array<{ title: string; file: string; line: number }> = []
  let skipped = 0

  // support/ holds tests too (the port contracts), so every .ts file is read, not only *.test.ts.
  for (const file of existsSync(nodeDir) ? filesUnder(nodeDir, '.ts') : []) {
    const absolute = path.join(nodeDir, file)
    try {
      const found = nodeTitles(readFileSync(absolute, 'utf8'), absolute)
      skipped += found.skipped
      for (const title of found.titles) titles.push({ ...title, file: `apps/node/test/${file}` })
    } catch (error) {
      const failure = scanFailure(error, repo)
      violations.push(`${failure.file}:${failure.line}: cannot read the test titles: ${failure.message}`)
    }
  }

  const names = new Set((existsSync(dotnetDir) ? filesUnder(dotnetDir, '.cs') : [])
    .flatMap((file) => csharpNames(readFileSync(path.join(dotnetDir, file), 'utf8'))))
  const excepted = new Set(exceptions.map((exception) => exception.title))
  for (const title of titles) {
    if (!names.has(title.title) && !excepted.has(title.title)) {
      violations.push(`${title.file}:${title.line}: no C# test has DisplayName "${title.title}"`)
    }
  }

  const nodeTitleSet = new Set(titles.map((title) => title.title))
  for (const exception of exceptions) {
    if (!nodeTitleSet.has(exception.title)) {
      violations.push(`exception "${exception.title}" matches no Node test: remove it from PARITY_EXCEPTIONS`)
    } else if (names.has(exception.title)) {
      violations.push(`exception "${exception.title}" has a C# test: remove it from PARITY_EXCEPTIONS`)
    }
  }
  return { violations, skipped }
}
