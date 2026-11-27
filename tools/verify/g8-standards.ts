// G8: the parts of docs/code-standards.md a scanner can check (D19).
// 1. Every `as` in src/ has a one-line reason in a comment on the line above (`as const` and
//    import or export renames are not casts).
// 2. No assertion inside an `if` in a test: an assertion that can be skipped proves nothing
//    (`assert.fail` is the exception: it is how a test narrows a result).
// 3. No unused export in src/: an exported name is used in another file, and a name a face
//    (`index.ts`) exports is used outside the face's own directory.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { ImportError, tokenize, type Token } from './imports.ts'

export type StandardsViolation = { file: string; line: number; message: string }

type Source = { file: string; absolute: string; text: string; tokens: Token[] }

function typeScriptFiles(root: string): string[] {
  if (!existsSync(root)) return []
  return readdirSync(root, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort()
}

// Tests may hold non-ASCII on purpose (inputs the SQL capability must refuse); the test rule
// does not look at them, so test files are read with each such character as '?'.
const NOT_ASCII = /[^\t\n\x20-\x7e]/g

function load(root: string, base: string, lenient: boolean): Source[] {
  return typeScriptFiles(root).map((absolute) => {
    const raw = readFileSync(absolute, 'utf8')
    const text = lenient ? raw.replace(NOT_ASCII, '?') : raw
    return { file: path.relative(base, absolute), absolute, text, tokens: tokenize(text, absolute).tokens }
  })
}

function isPunctuation(token: Token | undefined, value: string): boolean {
  return token?.type === 'punctuation' && token.value === value
}

function isIdentifier(token: Token | undefined, value: string): boolean {
  return token?.type === 'identifier' && token.value === value
}

/** Indexes of tokens inside the braces of `import {...}` and `export {...}` statements. */
function moduleBraceIndexes(tokens: Token[]): Set<number> {
  const inside = new Set<number>()
  for (const [index, token] of tokens.entries()) {
    if (!isIdentifier(token, 'import') && !isIdentifier(token, 'export')) continue
    let at = index + 1
    if (isIdentifier(tokens[at], 'type')) at += 1
    if (!isPunctuation(tokens[at], '{')) continue
    for (at += 1; at < tokens.length && !isPunctuation(tokens[at], '}'); at += 1) inside.add(at)
  }
  return inside
}

function castsWithoutReason(source: Source): StandardsViolation[] {
  const lines = source.text.split('\n')
  const renames = moduleBraceIndexes(source.tokens)
  const violations: StandardsViolation[] = []
  for (const [index, token] of source.tokens.entries()) {
    if (!isIdentifier(token, 'as') || renames.has(index)) continue
    if (isPunctuation(source.tokens[index - 1], '*')) continue
    if (isIdentifier(source.tokens[index + 1], 'const')) continue
    const above = lines[token.line - 2]?.trim() ?? ''
    if (!above.startsWith('//')) {
      violations.push({
        file: source.file,
        line: token.line,
        message: 'a cast (`as`) needs a one-line reason in a comment on the line above',
      })
    }
  }
  return violations
}

/** The index of the token that closes the bracket opened at `open`, or -1. */
function closing(tokens: Token[], open: number, left: string, right: string): number {
  let depth = 0
  for (let at = open; at < tokens.length; at += 1) {
    if (isPunctuation(tokens[at], left)) depth += 1
    if (isPunctuation(tokens[at], right)) {
      depth -= 1
      if (depth === 0) return at
    }
  }
  return -1
}

function assertionsInsideIf(source: Source): StandardsViolation[] {
  const violations: StandardsViolation[] = []
  const { tokens } = source
  for (const [index, token] of tokens.entries()) {
    if (!isIdentifier(token, 'if') || !isPunctuation(tokens[index + 1], '(')) continue
    const conditionEnd = closing(tokens, index + 1, '(', ')')
    if (conditionEnd < 0) continue
    const bodyStart = conditionEnd + 1
    const bodyEnd = isPunctuation(tokens[bodyStart], '{')
      ? closing(tokens, bodyStart, '{', '}')
      : tokens.findIndex((later, at) => at > bodyStart && (isPunctuation(later, ';') || later.line > (tokens[bodyStart]?.line ?? 0)))
    const end = bodyEnd < 0 ? tokens.length : bodyEnd
    for (let at = bodyStart; at < end; at += 1) {
      const candidate = tokens[at]
      if (!isIdentifier(candidate, 'assert') || isPunctuation(tokens[at - 1], '.')) continue
      if (isPunctuation(tokens[at + 1], '.') && isIdentifier(tokens[at + 2], 'fail')) continue
      violations.push({
        file: source.file,
        line: candidate?.line ?? token.line,
        message: 'an assertion inside an `if` can be skipped; assert the condition, then the value',
      })
    }
  }
  return violations
}

/** Names a file exports: declarations, `export { a, b as c }` and re-exports by name. */
function exportedNames(tokens: Token[]): { name: string; line: number }[] {
  const names: { name: string; line: number }[] = []
  for (const [index, token] of tokens.entries()) {
    if (!isIdentifier(token, 'export')) continue
    let at = index + 1
    if (isIdentifier(tokens[at], 'type') && isPunctuation(tokens[at + 1], '{')) at += 1
    if (isPunctuation(tokens[at], '{')) {
      for (at += 1; at < tokens.length && !isPunctuation(tokens[at], '}'); at += 1) {
        const name = tokens[at]
        const next = tokens[at + 1]
        if (name?.type !== 'identifier' || isIdentifier(name, 'type') || isIdentifier(name, 'as')) continue
        if (isIdentifier(next, 'as')) continue
        names.push({ name: name.value, line: name.line })
      }
      continue
    }
    while (['async', 'declare', 'abstract'].some((word) => isIdentifier(tokens[at], word))) at += 1
    const kind = tokens[at]
    const name = tokens[at + 1]
    if (kind?.type === 'identifier' && ['function', 'const', 'let', 'class', 'type', 'interface'].includes(kind.value) && name?.type === 'identifier') {
      names.push({ name: name.value, line: name.line })
    }
  }
  return names
}

function unusedExports(sources: Source[], users: Source[]): StandardsViolation[] {
  const violations: StandardsViolation[] = []
  for (const source of sources) {
    const isFace = path.basename(source.file) === 'index.ts'
    const directory = path.dirname(source.absolute)
    for (const { name, line } of exportedNames(source.tokens)) {
      const used = users.some((user) => {
        if (user.absolute === source.absolute) return false
        if (isFace && user.absolute.startsWith(directory + path.sep)) return false
        return user.tokens.some((token) => token.type === 'identifier' && token.value === name)
      })
      if (!used) {
        violations.push({
          file: source.file,
          line,
          message: isFace
            ? `\`${name}\` is exported by a face but used by nothing outside it`
            : `\`${name}\` is exported but used by no other file`,
        })
      }
    }
  }
  return violations
}

/** G8 over src/ (casts, unused exports) and test/ (assertions inside `if`). */
export function checkStandards(srcDir: string, testDir: string, base: string): StandardsViolation[] {
  let src: Source[]
  let tests: Source[]
  try {
    src = load(srcDir, base, false)
    tests = load(testDir, base, true)
  } catch (error) {
    if (!(error instanceof ImportError)) throw error
    return [{ file: path.relative(base, error.file), line: error.line, message: error.message.slice(error.message.indexOf(': ', error.message.indexOf(`:${error.line}`)) + 2) }]
  }
  // main.ts is the composition root: what it exports is the program's entry, used by nothing.
  const exporters = src.filter((source) => source.file !== path.join(path.relative(base, srcDir), 'main.ts'))
  return [
    ...src.flatMap(castsWithoutReason),
    ...unusedExports(exporters, [...src, ...tests]),
    ...tests.flatMap(assertionsInsideIf),
  ].sort((a, b) => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1))
}
