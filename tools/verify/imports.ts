import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

import { elementAt } from './checked.ts'

export class ImportError extends Error {
  file: string
  line: number

  constructor(file: string, line: number, message: string) {
    super(`${file}:${line}: ${message}`)
    this.name = 'ImportError'
    this.file = file
    this.line = line
  }
}

export type ImportRef = {
  specifier: string
  line: number
  typeOnly: boolean
  kind: 'import' | 'export' | 'side-effect' | 'dynamic'
}

export type Hazard = { name: string; line: number }

export type SqlTemplate = { line: number; text: string }

export type SqlMisuse = { line: number; otherTag?: boolean }

export type Call = {
  line: number
  name: 'exec' | 'prepare'
  arg: string | null
  /** J06: the one exact shape `(checkedSql: string) => <db>.prepare(checkedSql)`. */
  checked: boolean
}

/** What scanSource reads from one file (V-6: source.ts scanTree reads the same from its syntax tree). */
export type Scanned = {
  refs: ImportRef[]
  hazards: Hazard[]
  sqlTemplates: SqlTemplate[]
  sqlMisuses: SqlMisuse[]
  calls: Call[]
}

export type Token =
  | { type: 'identifier'; value: string; line: number }
  | { type: 'string'; value: string; line: number }
  | { type: 'punctuation'; value: string; line: number }
  | { type: 'number'; value: string; line: number }

const IDENTIFIER_START = /[A-Za-z_$]/
const IDENTIFIER_PART = /[A-Za-z0-9_$]/
const DIGIT = /[0-9]/
const NUMBER_PART = /[0-9A-Za-z_.]/
// Review addition: after these keywords a "/" starts a regular expression, not a division.
const REGEX_AFTER_KEYWORD = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do',
  'else', 'yield', 'await', 'default', 'extends',
])
// Second review addition: source files are printable ASCII, tabs and LF only. A lone CR, U+2028 or
// U+2029 ends a "//" comment for JavaScript but not for this scanner, and a non-ASCII space or
// letter could split or disguise a token, so such a file cannot be analysed.
const DISALLOWED_CHARACTER = /[^\t\n\x20-\x7e]/
// Second review addition: relative specifiers use only these characters (URL and path agree).
export const RELATIVE_SPECIFIER = /^\.\.?\/[A-Za-z0-9._/-]+$/
const BUILTIN_SPECIFIER = /^node:[a-z0-9_/]+$/

// Hazards that matter only when they are not a property name.
const NOT_AFTER_DOT = new Set(['process', 'globalThis', 'global', 'eval', 'Function'])
// Hazards that matter wherever they appear, including after a dot.
const ANYWHERE = new Set(['getBuiltinModule', 'createRequire', 'dlopen'])

/** Throws ImportError at the first character outside printable ASCII, tab and LF (V-6 keeps this text check). */
export function checkCharacters(source: string, file: string): void {
  const disallowed = DISALLOWED_CHARACTER.exec(source)
  if (disallowed !== null) {
    const at = source.slice(0, disallowed.index).split('\n').length
    const code = disallowed[0].codePointAt(0)?.toString(16).toUpperCase().padStart(4, '0')
    throw new ImportError(file, at, `character not allowed (ASCII and LF only): U+${code}`)
  }
}

export function tokenize(
  source: string,
  file: string,
): {
  tokens: Token[]
  regexLines: number[]
  sqlTemplates: SqlTemplate[]
  sqlMisuses: SqlMisuse[]
} {
  let index = 0
  let line = 1
  const tokens: Token[] = []
  const regexLines: number[] = []
  const sqlTemplates: SqlTemplate[] = []
  const sqlMisuses: SqlMisuse[] = []

  checkCharacters(source, file)

  // Skip a hashbang, but only if it is the first line.
  if (source.startsWith('#!')) {
    while (index < source.length && source[index] !== '\n') index += 1
  }

  function fail(atLine: number): never {
    throw new ImportError(file, atLine, 'cannot analyse file')
  }

  function bump(): void {
    if (source[index] === '\n') {
      line += 1
    }
    index += 1
  }

  function skipLineComment(): void {
    index += 2
    while (index < source.length && source[index] !== '\n') {
      index += 1
    }
  }

  function skipBlockComment(startLine: number): void {
    index += 2
    while (index < source.length) {
      if (source[index] === '*' && source[index + 1] === '/') {
        index += 2
        return
      }
      bump()
    }
    fail(startLine)
  }

  function decodeEscape(): string {
    if (index >= source.length) fail(line)
    const c = source.charAt(index)
    switch (c) {
      case 'b':
        index += 1
        return '\b'
      case 'f':
        index += 1
        return '\f'
      case 'n':
        index += 1
        return '\n'
      case 'r':
        index += 1
        return '\r'
      case 't':
        index += 1
        return '\t'
      case 'v':
        index += 1
        return '\v'
      case '0':
        index += 1
        return '\0'
      case 'x': {
        const hex = source.slice(index + 1, index + 3)
        if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
          index += 3
          return String.fromCharCode(Number.parseInt(hex, 16))
        }
        index += 1
        return 'x'
      }
      case 'u': {
        if (source[index + 1] === '{') {
          const end = source.indexOf('}', index + 2)
          if (end !== -1) {
            const hex = source.slice(index + 2, end)
            if (/^[0-9A-Fa-f]+$/.test(hex)) {
              index = end + 1
              return String.fromCodePoint(Number.parseInt(hex, 16))
            }
          }
          index += 1
          return 'u'
        }
        const hex = source.slice(index + 1, index + 5)
        if (/^[0-9A-Fa-f]{4}$/.test(hex)) {
          index += 5
          return String.fromCharCode(Number.parseInt(hex, 16))
        }
        index += 1
        return 'u'
      }
      default:
        index += 1
        return c
    }
  }

  function readString(quote: string, startLine: number): Token {
    index += 1
    let value = ''
    while (index < source.length) {
      const c = source.charAt(index)
      if (c === quote) {
        index += 1
        return { type: 'string', value, line: startLine }
      }
      if (c === '\\') {
        index += 1
        if (index >= source.length) fail(startLine)
        if (source[index] === '\n') {
          line += 1
          index += 1
          continue
        }
        if (source[index] === '\r') {
          index += 1
          if (source[index] === '\n') index += 1
          line += 1
          continue
        }
        value += decodeEscape()
        continue
      }
      if (c === '\n' || c === '\r') fail(startLine)
      value += c
      index += 1
    }
    fail(startLine)
  }

  /** Second review addition: fail closed on punctuation this scanner cannot classify safely. */
  function checkPunctuation(c: string): void {
    if (c === '\\') {
      // Unicode escapes in identifiers ("\u0070rocess") would hide a name from the hazard check.
      throw new ImportError(file, line, 'backslash outside a string')
    }
    if (c === '/') {
      // A "/" read as division but followed by a quote or backtick is probably a regex the
      // heuristic missed; reading on would let a string swallow the rest of the line.
      let ahead = index + 1
      while (source[ahead] === ' ' || source[ahead] === '\t') ahead += 1
      const next = source[ahead]
      if (next === "'" || next === '"' || next === '`') {
        throw new ImportError(file, line, 'cannot analyse file: "/" before a quote (use new RegExp, or parenthesise the division)')
      }
    }
  }

  /** Read a number token at the current index. */
  function readNumber(): void {
    const startLine = line
    let value = ''
    while (index < source.length && NUMBER_PART.test(source.charAt(index))) {
      value += source[index]
      index += 1
    }
    tokens.push({ type: 'number', value, line: startLine })
  }

  /** Read an identifier token at the current index. */
  function readIdentifier(): void {
    const startLine = line
    let value = ''
    while (index < source.length && IDENTIFIER_PART.test(source.charAt(index))) {
      value += source[index]
      index += 1
    }
    tokens.push({ type: 'identifier', value, line: startLine })
    // G4: the only accepted sql tag is `.sql` directly followed by a backtick. Record every other
    // property named sql (a type argument, an alias, a bracket string, or a call).
    if (value === 'sql' && isPunctuation(tokens[tokens.length - 2], '.') && source[index] !== '`') {
      sqlMisuses.push({ line: startLine })
    }
  }

  /** Tokenize the code inside `${ ... }` of a template literal. */
  function scanTemplateExpression(templateStartLine: number): void {
    let depth = 1
    while (index < source.length) {
      const c = source.charAt(index)
      if (c === '\n') {
        line += 1
        index += 1
        continue
      }
      if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v') {
        index += 1
        continue
      }
      if (c === '/' && source[index + 1] === '/') {
        skipLineComment()
        continue
      }
      if (c === '/' && source[index + 1] === '*') {
        skipBlockComment(line)
        continue
      }
      if (c === "'" || c === '"') {
        tokens.push(readString(c, line))
        continue
      }
      if (c === '`') {
        skipTemplate(line)
        continue
      }
      if (c === '/' && regexAllowed()) {
        skipRegex(line)
        continue
      }
      if (DIGIT.test(c)) {
        readNumber()
        continue
      }
      if (IDENTIFIER_START.test(c)) {
        readIdentifier()
        continue
      }
      if (c === '{') {
        tokens.push({ type: 'punctuation', value: '{', line })
        depth += 1
        index += 1
        continue
      }
      if (c === '}') {
        depth -= 1
        index += 1
        if (depth === 0) return
        tokens.push({ type: 'punctuation', value: '}', line })
        continue
      }
      checkPunctuation(c)
      tokens.push({ type: 'punctuation', value: c, line })
      index += 1
    }
    fail(templateStartLine)
  }

  /** Review addition: is a "/" here the start of a regular expression literal? */
  function regexAllowed(): boolean {
    const previous = tokens[tokens.length - 1]
    if (previous === undefined) return true
    if (previous.type === 'number' || previous.type === 'string') return false
    if (previous.type === 'identifier') return REGEX_AFTER_KEYWORD.has(previous.value)
    return ![')', ']', '}'].includes(previous.value)
  }

  /** Review addition: skip a regular expression literal so quotes and backticks inside it are not strings. */
  function skipRegex(startLine: number): void {
    regexLines.push(startLine)
    index += 1
    let inClass = false
    while (index < source.length) {
      const c = source.charAt(index)
      if (c === '\\') {
        index += 2
        continue
      }
      if (c === '\n' || c === '\r') fail(startLine)
      if (c === '[') inClass = true
      else if (c === ']') inClass = false
      else if (c === '/' && !inClass) {
        index += 1
        while (index < source.length && IDENTIFIER_PART.test(source.charAt(index))) index += 1
        return
      }
      index += 1
    }
    fail(startLine)
  }

  /** True when the tokens just before a backtick are the tag `sql` (bare or `.sql`). */
  function isSqlTag(): boolean {
    const last = tokens[tokens.length - 1]
    return last !== undefined && last.type === 'identifier' && last.value === 'sql'
  }

  /** Re-review addition: is the template about to start tagged (by a name, a call or an index)? */
  function isTagged(): boolean {
    const last = tokens[tokens.length - 1]
    if (last === undefined) return false
    if (last.type === 'identifier') return !REGEX_AFTER_KEYWORD.has(last.value)
    // ">" closes type arguments (db.all<Row>`...`), but not the ">" of an arrow "=>", which
    // returns a plain template. "x > `s`" is rare and fails closed.
    if (last.type !== 'punctuation') return false
    if (last.value === '>') return !isPunctuation(tokens[tokens.length - 2], '=')
    return last.value === ')' || last.value === ']'
  }

  function skipTemplate(startLine: number): void {
    const taggedSql = isSqlTag()
    // Re-review addition: a template tagged by anything but sql (db.all`...`, sql.all`...`,
    // db[`sql`]`...`) would run unchecked SQL, so every other tag is recorded as a misuse.
    // One misuse per line: db.sql<Row>`...` is already recorded as a misused sql tag.
    const alreadyRecorded = sqlMisuses.some((misuse) => misuse.line === startLine)
    if (!taggedSql && isTagged() && !alreadyRecorded) sqlMisuses.push({ line: startLine, otherTag: true })
    const text: string[] = []
    index += 1
    while (index < source.length) {
      const c = source.charAt(index)
      if (c === '\\') {
        text.push(c)
        index += 1
        if (index >= source.length) fail(startLine)
        if (source[index] === '\n') {
          line += 1
          text.push(source.charAt(index))
          index += 1
          continue
        }
        if (source[index] === '\r') {
          text.push(source.charAt(index))
          index += 1
          if (source[index] === '\n') {
            text.push(source.charAt(index))
            index += 1
          }
          line += 1
          continue
        }
        text.push(source.charAt(index))
        index += 1
        continue
      }
      if (c === '`') {
        index += 1
        if (taggedSql) sqlTemplates.push({ line: startLine, text: text.join('') })
        return
      }
      if (c === '$' && source[index + 1] === '{') {
        text.push('?')
        index += 2
        scanTemplateExpression(startLine)
        continue
      }
      text.push(c)
      bump()
    }
    fail(startLine)
  }

  while (index < source.length) {
    const c = source.charAt(index)
    if (c === '\n') {
      line += 1
      index += 1
      continue
    }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v') {
      index += 1
      continue
    }
    if (c === '/' && source[index + 1] === '/') {
      skipLineComment()
      continue
    }
    if (c === '/' && source[index + 1] === '*') {
      skipBlockComment(line)
      continue
    }
    if (c === "'" || c === '"') {
      tokens.push(readString(c, line))
      continue
    }
    if (c === '`') {
      skipTemplate(line)
      continue
    }
    if (c === '/' && regexAllowed()) {
      skipRegex(line)
      continue
    }
    if (DIGIT.test(c)) {
      readNumber()
      continue
    }
    if (IDENTIFIER_START.test(c)) {
      readIdentifier()
      continue
    }
    checkPunctuation(c)
    tokens.push({ type: 'punctuation', value: c, line })
    index += 1
  }

  // G4: a bracket string is the same property as a dot access, so 'sql', 'exec' and 'prepare'
  // string tokens are recorded wherever they appear.
  for (const token of tokens) {
    if (token.type === 'string' && token.value === 'sql') {
      sqlMisuses.push({ line: token.line })
    }
  }
  sqlMisuses.sort((left, right) => left.line - right.line)

  return { tokens, regexLines, sqlTemplates, sqlMisuses }
}

function isPunctuation(token: Token | undefined, value: string): boolean {
  return token !== undefined && token.type === 'punctuation' && token.value === value
}

function isIdentifier(token: Token | undefined, value?: string): boolean {
  return (
    token !== undefined &&
    token.type === 'identifier' &&
    (value === undefined || token.value === value)
  )
}

function isString(token: Token | undefined): token is Extract<Token, { type: 'string' }> {
  return token !== undefined && token.type === 'string'
}

function skipBraces(tokens: Token[], start: number): number {
  let depth = 0
  for (let index = start; index < tokens.length; index += 1) {
    if (isPunctuation(tokens[index], '{')) {
      depth += 1
    } else if (isPunctuation(tokens[index], '}')) {
      depth -= 1
      if (depth === 0) return index + 1
    }
  }
  return -1
}

function matchStaticImport(
  tokens: Token[],
  at: number,
): { specifier: string; typeOnly: boolean; end: number } | null {
  let index = at + 1
  let typeOnly = false

  if (isIdentifier(tokens[index], 'type')) {
    const after = tokens[index + 1]
    if (isIdentifier(after, 'from') && isString(tokens[index + 2])) {
      // "import type from './x.ts'" imports a default binding named type.
    } else if (
      isIdentifier(after) ||
      isPunctuation(after, '{') ||
      isPunctuation(after, '*')
    ) {
      typeOnly = true
      index += 1
    }
  }

  if (isPunctuation(tokens[index], '{')) {
    const end = skipBraces(tokens, index)
    if (end === -1) return null
    index = end
  } else if (isPunctuation(tokens[index], '*')) {
    index += 1
    if (isIdentifier(tokens[index], 'as')) {
      if (!isIdentifier(tokens[index + 1])) return null
      index += 2
    }
  } else if (isIdentifier(tokens[index])) {
    index += 1
    if (isPunctuation(tokens[index], ',')) {
      index += 1
      if (isPunctuation(tokens[index], '{')) {
        const end = skipBraces(tokens, index)
        if (end === -1) return null
        index = end
      } else if (isPunctuation(tokens[index], '*')) {
        index += 1
        if (isIdentifier(tokens[index], 'as')) {
          if (!isIdentifier(tokens[index + 1])) return null
          index += 2
        }
      } else {
        return null
      }
    }
  } else {
    return null
  }

  if (!isIdentifier(tokens[index], 'from') || !isString(tokens[index + 1])) {
    return null
  }
  return {
    specifier: elementAt(tokens, index + 1).value,
    typeOnly,
    end: index + 2,
  }
}

function matchExport(
  tokens: Token[],
  at: number,
): { specifier: string; typeOnly: boolean; end: number } | null {
  let index = at + 1
  let typeOnly = false

  if (isIdentifier(tokens[index], 'type')) {
    const after = tokens[index + 1]
    if (isPunctuation(after, '{') || isPunctuation(after, '*')) {
      typeOnly = true
      index += 1
    }
  }

  if (isPunctuation(tokens[index], '{')) {
    const end = skipBraces(tokens, index)
    if (end === -1) return null
    index = end
  } else if (isPunctuation(tokens[index], '*')) {
    index += 1
    if (isIdentifier(tokens[index], 'as')) {
      if (!isIdentifier(tokens[index + 1])) return null
      index += 2
    }
  } else {
    return null
  }

  if (!isIdentifier(tokens[index], 'from') || !isString(tokens[index + 1])) {
    return null
  }
  return {
    specifier: elementAt(tokens, index + 1).value,
    typeOnly,
    end: index + 2,
  }
}

/** Scan one token stream for import and re-export references. */
function scanRefs(tokens: Token[], file: string): ImportRef[] {
  const refs: ImportRef[] = []

  for (let index = 0; index < tokens.length; index += 1) {
    const token = elementAt(tokens, index)
    if (token.type !== 'identifier') continue
    const previous = tokens[index - 1]

    if (token.value === 'import') {
      if (isPunctuation(previous, '.')) continue
      const next = tokens[index + 1]
      if (next === undefined) {
        throw new ImportError(file, token.line, 'unrecognised import')
      }
      if (isString(next)) {
        refs.push({
          specifier: next.value,
          line: token.line,
          typeOnly: false,
          kind: 'side-effect',
        })
        index += 1
        continue
      }
      if (isPunctuation(next, '(')) {
        const argument = tokens[index + 2]
        if (isString(argument) && isPunctuation(tokens[index + 3], ')')) {
          refs.push({
            specifier: argument.value,
            line: token.line,
            typeOnly: false,
            kind: 'dynamic',
          })
          index += 3
          continue
        }
        throw new ImportError(file, token.line, 'non-literal dynamic import')
      }
      if (isPunctuation(next, '.')) {
        if (isIdentifier(tokens[index + 2], 'meta')) continue
        throw new ImportError(file, token.line, 'unrecognised import')
      }
      const match = matchStaticImport(tokens, index)
      if (match === null) {
        throw new ImportError(file, token.line, 'unrecognised import')
      }
      refs.push({
        specifier: match.specifier,
        line: token.line,
        typeOnly: match.typeOnly,
        kind: 'import',
      })
      index = match.end - 1
      continue
    }

    if (token.value === 'export') {
      if (isPunctuation(previous, '.')) continue
      const match = matchExport(tokens, index)
      if (match !== null) {
        refs.push({
          specifier: match.specifier,
          line: token.line,
          typeOnly: match.typeOnly,
          kind: 'export',
        })
        index = match.end - 1
      }
      continue
    }

    // Second review addition: a recognised import or export jumps past its "from '<spec>'", so a
    // "from" followed by a string that is reached here belongs to a form this scanner does not
    // understand (for example export * as "ns" from '...'). Fail instead of dropping the edge.
    if (token.value === 'from' && !isPunctuation(previous, '.') && isString(tokens[index + 1])) {
      throw new ImportError(file, token.line, 'unrecognised import or export')
    }

    if (token.value === 'require') {
      if (isPunctuation(previous, '.')) continue
      if (isPunctuation(tokens[index + 1], '(')) {
        throw new ImportError(file, token.line, 'require is not allowed')
      }
    }
  }

  return refs
}

/** J5: the dynamic-loading names in a token stream, and a hazard per regular expression (V-6 keeps it on tokens). */
export function findHazards(tokens: Token[], regexLines: number[]): Hazard[] {
  const hazards: Hazard[] = []
  for (let index = 0; index < tokens.length; index += 1) {
    const token = elementAt(tokens, index)
    // Second review addition: the Function constructor reached by a key ({ constructor: F }) or a
    // computed name (x['constructor']).
    if (token.type === 'string' && token.value === 'constructor') {
      hazards.push({ name: 'constructor', line: token.line })
      continue
    }
    // Final review addition: the names that load code, written as bracket strings.
    if (token.type === 'string' && ANYWHERE.has(token.value)) {
      hazards.push({ name: token.value, line: token.line })
      continue
    }
    if (token.type !== 'identifier') continue
    // "...process" is a spread, not a property access.
    const spread =
      isPunctuation(tokens[index - 1], '.') &&
      isPunctuation(tokens[index - 2], '.') &&
      isPunctuation(tokens[index - 3], '.')
    const afterDot = isPunctuation(tokens[index - 1], '.') && !spread
    if (afterDot && token.value === 'constructor') {
      hazards.push({ name: '.constructor', line: token.line })
    }
    if (!afterDot && token.value === 'constructor' && isPunctuation(tokens[index + 1], ':')) {
      hazards.push({ name: 'constructor', line: token.line })
    }
    if (ANYWHERE.has(token.value) || (!afterDot && NOT_AFTER_DOT.has(token.value))) {
      // Final review addition: "process.env" and "process.argv" are named apart, so that main.ts
      // can be allowed exactly those and not process['getBuiltinModule'] or process.binding.
      const member = tokens[index + 2]
      const environment =
        token.value === 'process' &&
        isPunctuation(tokens[index + 1], '.') &&
        member !== undefined &&
        member.type === 'identifier' &&
        (member.value === 'env' || member.value === 'argv')
      hazards.push({ name: environment ? `process.${member.value}` : token.value, line: token.line })
    }
  }
  for (const line of regexLines) hazards.push({ name: 'regex literal', line })
  hazards.sort((left, right) => left.line - right.line)
  return hazards
}

function findCalls(tokens: Token[]): Call[] {
  const calls: Call[] = []
  for (let index = 0; index < tokens.length; index += 1) {
    const token = elementAt(tokens, index)
    // A bracket string reaches the same member as a dot access, so 'exec' and 'prepare' count.
    if (token.type === 'string') {
      if (token.value === 'exec' || token.value === 'prepare') {
        calls.push({ line: token.line, name: token.value, arg: null, checked: false })
      }
      continue
    }
    if (!isPunctuation(token, '.')) continue
    const name = tokens[index + 1]
    if (name === undefined || name.type !== 'identifier') continue
    if (name.value !== 'exec' && name.value !== 'prepare') continue
    // Record the access whatever follows (`.exec?.()`, `.exec.call()`), and the string argument
    // only for the direct `.exec('...')` / `.prepare('...')` form.
    // Re-review fix: only a single string literal counts ("'SELECT ' + table" is not one).
    const arg = isPunctuation(tokens[index + 2], '(') && isString(tokens[index + 3]) &&
      isPunctuation(tokens[index + 4], ')')
      ? elementAt(tokens, index + 3).value
      : null
    calls.push({ line: name.line, name: name.value, arg, checked: isCheckedPrepare(tokens, index) })
  }
  return calls
}

/**
 * J06 ruling: the factory may prepare text the runtime SQL capability has checked, in exactly one
 * shape, an arrow whose only parameter is `checkedSql: string` and whose body is
 * `<db>.prepare(checkedSql)`. `index` is the position of the dot before `prepare`.
 */
function isCheckedPrepare(tokens: Token[], index: number): boolean {
  const at = (offset: number): Token | undefined => tokens[index + offset]
  const isIdentifier = (token: Token | undefined, value?: string): boolean =>
    token !== undefined && token.type === 'identifier' && (value === undefined || token.value === value)
  return (
    isIdentifier(at(1), 'prepare') &&
    isPunctuation(at(2), '(') &&
    isIdentifier(at(3), 'checkedSql') &&
    isPunctuation(at(4), ')') &&
    isIdentifier(at(-1)) &&
    isPunctuation(at(-2), '>') &&
    isPunctuation(at(-3), '=') &&
    isPunctuation(at(-4), ')') &&
    isIdentifier(at(-5), 'string') &&
    isPunctuation(at(-6), ':') &&
    isIdentifier(at(-7), 'checkedSql') &&
    isPunctuation(at(-8), '(')
  )
}

/** Scan one source file for imports, re-exports, dynamic-loading hazards, SQL and calls. */
export function scanSource(source: string, file: string): Scanned {
  const { tokens, regexLines, sqlTemplates, sqlMisuses } = tokenize(source, file)
  const refs = scanRefs(tokens, file)
  const hazards = findHazards(tokens, regexLines)
  const calls = findCalls(tokens)
  return { refs, hazards, sqlTemplates, sqlMisuses, calls }
}

/** Scan one source file for import and re-export references. */
export function scanImports(source: string, file: string): ImportRef[] {
  return scanSource(source, file).refs
}

export type Resolved =
  | { kind: 'file'; path: string }
  | { kind: 'builtin'; name: string }

/** Resolve one specifier against a file inside srcDir. */
export function resolveImport(
  fromFile: string,
  specifier: string,
  srcDir: string,
): Resolved {
  // Review additions: Node resolves a specifier as a URL and this gate as a path. Node drops a
  // query or fragment, decodes %XX, reads "\\" as "/" and deletes tabs and newlines, so anything
  // outside a plain character set could make the two disagree.
  if (specifier.startsWith('node:') ? !BUILTIN_SPECIFIER.test(specifier) : (specifier.startsWith('.') && !RELATIVE_SPECIFIER.test(specifier))) {
    throw new Error(`specifier may only use A-Z a-z 0-9 . _ / -: ${JSON.stringify(specifier)}`)
  }

  if (specifier.startsWith('node:')) {
    return { kind: 'builtin', name: specifier.slice('node:'.length) }
  }

  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    const root = path.resolve(srcDir)
    const resolved = path.resolve(path.dirname(path.resolve(fromFile)), specifier)
    if (!resolved.endsWith('.ts')) {
      throw new Error(`relative import must name a .ts file: ${specifier}`)
    }
    const relative = path.relative(root, resolved)
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error(`import leaves src: ${specifier}`)
    }
    let target
    try {
      target = statSync(resolved)
    } catch {
      throw new Error(`unresolved import ${specifier}`)
    }
    if (!target.isFile()) {
      throw new Error(`unresolved import ${specifier}`)
    }

    // Walk from src/ to the target: every segment must exist with exactly this spelling and no
    // segment may be a symlink, so the URL a runtime resolves and the path this gate reads agree.
    let current = root
    for (const segment of relative.split(path.sep).filter((part) => part !== '')) {
      let entries: string[]
      try {
        entries = readdirSync(current)
      } catch {
        throw new Error(`unresolved import ${specifier}`)
      }
      if (!entries.includes(segment)) {
        throw new Error(`unresolved import ${specifier}`)
      }
      current = path.join(current, segment)
      let stats
      try {
        stats = lstatSync(current)
      } catch {
        throw new Error(`unresolved import ${specifier}`)
      }
      if (stats.isSymbolicLink()) {
        throw new Error(`import through a symlink: ${specifier}`)
      }
    }
    return { kind: 'file', path: resolved }
  }

  throw new Error(`package import not allowed: ${specifier}`)
}

export type ImportEdge = {
  from: string
  to: string
  line: number
  typeOnly: boolean
  kind: ImportRef['kind']
}

export type ImportHazard = { file: string; line: number; name: string }

export type ImportSqlTemplate = { file: string; line: number; text: string }

export type ImportSqlMisuse = { file: string; line: number; otherTag: boolean }

export type ImportCall = {
  file: string
  line: number
  name: 'exec' | 'prepare'
  arg: string | null
  checked: boolean
}

export type ImportGraph = {
  files: string[]
  edges: ImportEdge[]
  others: string[]
  hazards: ImportHazard[]
  sqlTemplates: ImportSqlTemplate[]
  sqlMisuses: ImportSqlMisuse[]
  calls: ImportCall[]
}

/**
 * Build the import graph for every .ts file under srcDir, plus everything else. `scan` is only for V-6's
 * equivalence test, which also passes the parser's reader (source.ts); the gates always use scanSource.
 */
export function buildImportGraph(
  srcDir: string,
  scan: (source: string, file: string) => Scanned = scanSource,
): ImportGraph {
  const root = path.resolve(srcDir)
  const dirents = readdirSync(root, { withFileTypes: true, recursive: true })
  const files: string[] = []
  const others: string[] = []

  for (const entry of dirents) {
    const parent = entry.parentPath
    const absolute = path.resolve(parent, entry.name)
    if (entry.isDirectory()) {
      if (entry.name.endsWith('.ts')) others.push(absolute)
      continue
    }
    if (entry.isFile() && entry.name.endsWith('.ts')) {
      files.push(absolute)
    } else {
      others.push(absolute)
    }
  }
  files.sort()
  others.sort()

  const edges: ImportEdge[] = []
  const hazards: ImportHazard[] = []
  const sqlTemplates: ImportSqlTemplate[] = []
  const sqlMisuses: ImportSqlMisuse[] = []
  const calls: ImportCall[] = []
  for (const file of files) {
    const source = readFileSync(file, 'utf8')
    const scanned = scan(source, file)
    for (const hazard of scanned.hazards) {
      hazards.push({ file, line: hazard.line, name: hazard.name })
    }
    for (const template of scanned.sqlTemplates) {
      sqlTemplates.push({ file, line: template.line, text: template.text })
    }
    for (const misuse of scanned.sqlMisuses) {
      sqlMisuses.push({ file, line: misuse.line, otherTag: misuse.otherTag === true })
    }
    for (const call of scanned.calls) {
      calls.push({ file, line: call.line, name: call.name, arg: call.arg, checked: call.checked })
    }
    for (const ref of scanned.refs) {
      let resolved: Resolved
      try {
        resolved = resolveImport(file, ref.specifier, root)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        throw new ImportError(file, ref.line, message)
      }
      edges.push({
        from: file,
        to: resolved.kind === 'file' ? resolved.path : `node:${resolved.name}`,
        line: ref.line,
        typeOnly: ref.typeOnly,
        kind: ref.kind,
      })
    }
  }

  return { files, edges, others, hazards, sqlTemplates, sqlMisuses, calls }
}

/** Return one entry per value-import cycle in the graph. */
export function findCycles(graph: ImportGraph): string[][] {
  const nodes = [...graph.files].sort()
  const adjacency = new Map<string, string[]>()
  for (const node of nodes) adjacency.set(node, [])
  for (const edge of graph.edges) {
    if (edge.typeOnly) continue
    if (edge.to.startsWith('node:')) continue
    const targets = adjacency.get(edge.from)
    if (targets === undefined || !adjacency.has(edge.to)) continue
    if (!targets.includes(edge.to)) targets.push(edge.to)
  }

  let nextIndex = 0
  const indices = new Map<string, number>()
  const lowLinks = new Map<string, number>()
  const onStack = new Set<string>()
  const stack: string[] = []
  const components: string[][] = []

  function strongConnect(node: string): void {
    indices.set(node, nextIndex)
    lowLinks.set(node, nextIndex)
    nextIndex += 1
    stack.push(node)
    onStack.add(node)

    for (const target of adjacency.get(node) ?? []) {
      if (!indices.has(target)) {
        strongConnect(target)
        lowLinks.set(
          node,
          Math.min(lowLinks.get(node) as number, lowLinks.get(target) as number),
        )
      } else if (onStack.has(target)) {
        lowLinks.set(
          node,
          Math.min(lowLinks.get(node) as number, indices.get(target) as number),
        )
      }
    }

    if (lowLinks.get(node) === indices.get(node)) {
      const component: string[] = []
      let current = ''
      do {
        current = stack.pop() as string
        onStack.delete(current)
        component.push(current)
      } while (current !== node)
      const selfLoop =
        component.length === 1 &&
        (adjacency.get(elementAt(component, 0)) ?? []).includes(elementAt(component, 0))
      if (component.length > 1 || selfLoop) {
        components.push([...component].sort())
      }
    }
  }

  for (const node of nodes) {
    if (!indices.has(node)) strongConnect(node)
  }

  components.sort((a, b) => (elementAt(a, 0) < elementAt(b, 0) ? -1 : elementAt(a, 0) > elementAt(b, 0) ? 1 : 0))
  return components
}
