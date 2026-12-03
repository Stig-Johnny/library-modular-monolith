// V-6 (D52, D53): what the reader of a source file gives. The parser's reader (source.ts), which every gate uses,
// returns these results, refuses with ImportError, checks the characters first (J1, a text check kept by D37) and
// reads the loading hazards from the token stream (J5). One home for each, so imports.ts and source.ts do not
// import each other (and G6 finds no copy).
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

export type Call<Name extends string = string> = {
  line: number
  name: Name
  arg: string | null
  /** The prepared call uses the checked string parameter of the configured callback. */
  checked: boolean
}

/** What the reader reads from one file (source.ts scanTree, from its syntax tree). */
export type Scanned<Name extends string = string> = {
  refs: ImportRef[]
  hazards: Hazard[]
  sqlTemplates: SqlTemplate[]
  sqlMisuses: SqlMisuse[]
  calls: Call<Name>[]
}

/** Match a source spelling to its role while retaining the spelling for findings. */
export type SqlMember<Name extends string> =
  | { kind: 'tag' }
  | { kind: 'execute' | 'prepare'; name: Name }

export type SqlNames<Name extends string> = {
  member(word: string): SqlMember<Name> | undefined
  checkedParameter(word: string): boolean
}

export type Token =
  | { type: 'identifier'; value: string; line: number }
  | { type: 'string'; value: string; line: number }
  | { type: 'punctuation'; value: string; line: number }
  | { type: 'number'; value: string; line: number }

// Second review addition: source files are printable ASCII, tabs and LF only. A lone CR, U+2028 or
// U+2029 ends a "//" comment for JavaScript but not for this scanner, and a non-ASCII space or
// letter could split or disguise a token, so such a file cannot be analysed.
const DISALLOWED_CHARACTER = /[^\t\n\x20-\x7e]/
// Hazards that matter only when they are not a property name.
const NOT_AFTER_DOT = new Set(['process', 'globalThis', 'global', 'eval', 'Function'])
// Hazards that matter wherever they appear, including after a dot.
export const SQLITE_EXTENSION_NAMES: ReadonlySet<string> = new Set(['allowExtension', 'enableLoadExtension', 'loadExtension'])
const ANYWHERE = new Set(['getBuiltinModule', 'createRequire', 'dlopen', ...SQLITE_EXTENSION_NAMES])

/** Throws ImportError at the first character outside printable ASCII, tab and LF (V-6 keeps this text check). */
export function checkCharacters(source: string, file: string): void {
  const disallowed = DISALLOWED_CHARACTER.exec(source)
  if (disallowed !== null) {
    const at = source.slice(0, disallowed.index).split('\n').length
    const code = disallowed[0].codePointAt(0)?.toString(16).toUpperCase().padStart(4, '0')
    throw new ImportError(file, at, `character not allowed (ASCII and LF only): U+${code}`)
  }
}

function isPunctuation(token: Token | undefined, value: string): boolean {
  return token?.type === 'punctuation' && token.value === value
}

/**
 * Is the token at `index` a property name: right after "." (so also after "?.")? The last dot of a spread ("...")
 * is not a member access, so `...process` and (V-6 step 4, #144) `...import(` and `...require(` are not properties.
 */
export function isAfterDot(tokens: Token[], index: number): boolean {
  // "...process" is a spread, not a property access.
  const spread =
    isPunctuation(tokens[index - 1], '.') &&
    isPunctuation(tokens[index - 2], '.') &&
    isPunctuation(tokens[index - 3], '.')
  return isPunctuation(tokens[index - 1], '.') && !spread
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
    const afterDot = isAfterDot(tokens, index)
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
