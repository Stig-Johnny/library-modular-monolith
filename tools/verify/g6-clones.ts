// G6: copied code. Two runs of 60 or more tokens that are the same once names and literals are
// replaced are one piece of knowledge written twice (docs/code-standards.md, "one concept, one
// home"). Import and re-export statements are left out: their shape repeats by nature.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { scanFailure } from './gate.ts'
import { tokenize, type Token } from './imports.ts'

export const MINIMUM_CLONE_TOKENS = 60

export type Clone = {
  first: { file: string; startLine: number; endLine: number }
  second: { file: string; startLine: number; endLine: number }
  tokens: number
  /** FNV-1a of the clone's normalised shapes: names one clone, whatever lines it moves to. */
  fingerprint: string
}

export type CloneException = {
  files: [string, string]
  /** The one clone this exception waives (review S-15: a pair alone would waive every later copy). */
  fingerprint: string
  owner: string
  rationale: string
  expires: string
}

/** `rule` is the id in tools/verify/rules.ts (D52). */
export type CloneViolation = { rule: string; file: string; line: number; message: string }

// Keywords keep their identity, so `if (a) return b` and `while (a) b()` stay different shapes.
const KEYWORDS = new Set([
  'as', 'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'default',
  'delete', 'do', 'else', 'export', 'extends', 'false', 'finally', 'for', 'function', 'if',
  'import', 'in', 'instanceof', 'let', 'new', 'null', 'of', 'return', 'static', 'super', 'switch',
  'this', 'throw', 'true', 'try', 'type', 'typeof', 'undefined', 'void', 'while', 'yield',
])

type Normalised = { file: string; kinds: string[]; lines: number[] }

function shapeOf(token: Token): string {
  if (token.type === 'identifier') return KEYWORDS.has(token.value) ? token.value : 'I'
  if (token.type === 'punctuation') return token.value
  return 'L'
}

/** True when the token starts a statement: the file's start, or after `;`, `{` or `}`. */
function startsStatement(previous: Token | undefined): boolean {
  return (
    previous === undefined ||
    (previous.type === 'punctuation' && [';', '{', '}'].includes(previous.value))
  )
}

function isPunctuation(token: Token | undefined, value: string): boolean {
  return token?.type === 'punctuation' && token.value === value
}

/** Is `tokens[index]` (an `export`) the start of `export * from` or `export [type] { ... } from`? */
function isReexport(tokens: Token[], index: number): boolean {
  let at = index + 1
  if (isPunctuation(tokens[at], '*')) return true
  const afterExport = tokens[at]
  if (afterExport?.type === 'identifier' && afterExport.value === 'type') at += 1
  if (!isPunctuation(tokens[at], '{')) return false
  while (at < tokens.length && !isPunctuation(tokens[at], '}')) at += 1
  const afterBrace = tokens[at + 1]
  return afterBrace?.type === 'identifier' && afterBrace.value === 'from'
}

/** The file's token shapes, without import statements and re-exports: their shape repeats by nature. */
function normalise(file: string, tokens: Token[]): Normalised {
  const kinds: string[] = []
  const lines: number[] = []
  let skippingModuleStatement = false
  let previous: Token | undefined
  for (const [index, token] of tokens.entries()) {
    if (!skippingModuleStatement && token.type === 'identifier' && startsStatement(previous)) {
      const next = tokens[index + 1]
      const isImport = token.value === 'import' && !isPunctuation(next, '(') && !isPunctuation(next, '.')
      skippingModuleStatement = isImport || (token.value === 'export' && isReexport(tokens, index))
    }
    previous = token
    if (skippingModuleStatement) {
      // The module specifier (a string) ends the statement.
      if (token.type === 'string') skippingModuleStatement = false
      continue
    }
    kinds.push(shapeOf(token))
    lines.push(token.line)
  }
  return { file, kinds, lines }
}

function sourceFiles(root: string): string[] {
  if (!existsSync(root)) return []
  const files: string[] = []
  for (const entry of readdirSync(root, { withFileTypes: true, recursive: true })) {
    const relative = path.relative(root, path.join(entry.parentPath, entry.name))
    // Review S-16: only the root's own fixtures/ and types/ are left out, never a folder deeper in src/.
    const [top] = relative.split(path.sep)
    if (top === 'fixtures' || top === 'types' || top === 'node_modules') continue
    // Tests are tables of cases by design; G6 checks the code they test.
    if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      files.push(path.join(entry.parentPath, entry.name))
    }
  }
  return files.sort()
}

function sameRun(left: Normalised, leftStart: number, right: Normalised, rightStart: number): number {
  let length = 0
  while (
    leftStart + length < left.kinds.length &&
    rightStart + length < right.kinds.length &&
    left.kinds[leftStart + length] === right.kinds[rightStart + length] &&
    !(left === right && leftStart + length >= rightStart)
  ) {
    length += 1
  }
  return length
}

function fingerprintOf(kinds: readonly string[]): string {
  let hash = 0x811c9dc5
  for (const character of kinds.join(' ')) {
    hash ^= character.charCodeAt(0)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

function lineAt(source: Normalised, index: number): number {
  const line = source.lines[index]
  if (line === undefined) throw new Error(`internal: no token ${index} in ${source.file}`)
  return line
}

/** The hand lexer's tokens of one file: what G6 reads. */
function lexedTokens(text: string, file: string): Token[] {
  return tokenize(text, file).tokens
}

/**
 * Every maximal run of at least MINIMUM_CLONE_TOKENS equal shapes, between or within files. `read` is only for
 * V-6's equivalence test, which also passes the parser's token stream; the gate always uses the hand lexer.
 */
export function findClones(
  roots: string[],
  displayBase: string,
  read: (text: string, file: string) => Token[] = lexedTokens,
): Clone[] {
  const sources: Normalised[] = []
  for (const root of roots) {
    for (const file of sourceFiles(root)) {
      const tokens = read(readFileSync(file, 'utf8'), file)
      sources.push(normalise(path.relative(displayBase, file), tokens))
    }
  }

  const windows = new Map<string, { source: number; start: number }[]>()
  for (const [sourceIndex, source] of sources.entries()) {
    for (let start = 0; start + MINIMUM_CLONE_TOKENS <= source.kinds.length; start += 1) {
      const key = source.kinds.slice(start, start + MINIMUM_CLONE_TOKENS).join(' ')
      const seen = windows.get(key) ?? []
      seen.push({ source: sourceIndex, start })
      windows.set(key, seen)
    }
  }

  const clones: Clone[] = []
  for (const occurrences of windows.values()) {
    for (const [index, left] of occurrences.entries()) {
      for (const right of occurrences.slice(index + 1)) {
        const leftSource = sources[left.source]
        const rightSource = sources[right.source]
        if (leftSource === undefined || rightSource === undefined) continue
        // Report each clone once, from its first window: skip a pair whose previous tokens match too.
        const extendsEarlier =
          left.start > 0 &&
          right.start > 0 &&
          leftSource.kinds[left.start - 1] === rightSource.kinds[right.start - 1] &&
          !(leftSource === rightSource && left.start - 1 + MINIMUM_CLONE_TOKENS > right.start - 1)
        if (extendsEarlier) continue
        const length = sameRun(leftSource, left.start, rightSource, right.start)
        if (length < MINIMUM_CLONE_TOKENS) continue
        clones.push({
          first: { file: leftSource.file, startLine: lineAt(leftSource, left.start), endLine: lineAt(leftSource, left.start + length - 1) },
          second: { file: rightSource.file, startLine: lineAt(rightSource, right.start), endLine: lineAt(rightSource, right.start + length - 1) },
          tokens: length,
          fingerprint: fingerprintOf(leftSource.kinds.slice(left.start, left.start + length)),
        })
      }
    }
  }
  return clones.sort((a, b) =>
    a.first.file === b.first.file ? a.first.startLine - b.first.startLine : a.first.file < b.first.file ? -1 : 1,
  )
}

function covers(exception: CloneException, clone: Clone): boolean {
  const pair = [clone.first.file, clone.second.file].sort().join('\n')
  return [...exception.files].sort().join('\n') === pair && exception.fingerprint === clone.fingerprint
}

/** G6: clones not covered by a live exception, and every expired exception. `today` is YYYY-MM-DD. */
export function checkClones(
  roots: string[],
  displayBase: string,
  exceptions: CloneException[],
  today: string,
): CloneViolation[] {
  let clones: Clone[]
  try {
    clones = findClones(roots, displayBase)
  } catch (error) {
    return [{ rule: 'G6-scan', ...scanFailure(error, displayBase) }]
  }
  const violations: CloneViolation[] = []
  for (const exception of exceptions) {
    if (exception.expires < today) {
      violations.push({
        rule: 'G6-exception',
        file: exception.files[0],
        line: 1,
        message: `clone exception expired on ${exception.expires} (owner ${exception.owner}): ${exception.files.join(' and ')}`,
      })
    } else if (!clones.some((clone) => covers(exception, clone))) {
      violations.push({
        rule: 'G6-exception',
        file: exception.files[0],
        line: 1,
        message: `clone exception ${exception.fingerprint} matches no clone any more; remove it: ${exception.files.join(' and ')}`,
      })
    }
  }
  for (const clone of clones) {
    if (exceptions.some((exception) => exception.expires >= today && covers(exception, clone))) continue
    violations.push({
      rule: 'G6-clone',
      file: clone.first.file,
      line: clone.first.startLine,
      message:
        `${clone.tokens} tokens (lines ${clone.first.startLine}-${clone.first.endLine}) repeat in ` +
        `${clone.second.file}:${clone.second.startLine}-${clone.second.endLine}; give them one home (clone ${clone.fingerprint})`,
    })
  }
  return violations
}

/** Read the exceptions file; a missing file means no exceptions. */
export function loadCloneExceptions(file: string): CloneException[] {
  if (!existsSync(file)) return []
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!Array.isArray(parsed)) throw new Error(`${file}: expected a list of exceptions`)
  return parsed.map((entry: unknown, index) => {
    // Parsed JSON: the shape is checked field by field below.
    const record = typeof entry === 'object' && entry !== null ? (entry as Record<string, unknown>) : {}
    const files = record['files']
    const { fingerprint, owner, rationale, expires } = record
    if (
      !Array.isArray(files) || files.length !== 2 || !files.every((name) => typeof name === 'string') ||
      typeof fingerprint !== 'string' || !/^[0-9a-f]{8}$/.test(fingerprint) ||
      typeof owner !== 'string' || typeof rationale !== 'string' ||
      typeof expires !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(expires)
    ) {
      throw new Error(`${file}: exception ${index} needs files (two paths), fingerprint, owner, rationale and expires (YYYY-MM-DD)`)
    }
    return { files: [String(files[0]), String(files[1])], fingerprint, owner, rationale, expires }
  })
}
