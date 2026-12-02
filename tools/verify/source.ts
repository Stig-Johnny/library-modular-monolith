// V-6 (D52, D53): the one module that loads the TypeScript parser, under the review addendum's conditions
// 6.11-6.14 (docs/security/typescript-review-addendum-v6.md). It checks the SHA-256 of lib/typescript.js and
// its package.json before loading them (6.13, in-process: CI and the VM runner check them too), loads the file
// by its explicit relative path (6.12), refuses any other version, and proves at load that parse diagnostics can
// be read (6.14). parse() turns one file's text into a syntax tree or throws ImportError, as the scanner does;
// tokensOf() (step 2) reads that tree's token stream in the hand lexer's shape, and scanTree() (step 3) reads
// from the tree what the hand scanner read from its tokens. Since step 4 every gate reads through them
// (imports.ts tokenize and scanSource); step 5 retired the hand scanner after the equivalence test had held.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { elementAt } from './checked.ts'
import { configuredSqlNames } from './engine/sql-names.ts'
import { repositoryPolicy } from './repository-config.ts'
import {
  ImportError,
  checkCharacters,
  findHazards,
  isAfterDot,
  type Call,
  type ImportRef,
  type LegacyCallName,
  type Scanned,
  type SqlMisuse,
  type SqlNames,
  type Token,
} from './scanned.ts'
import type * as TS from '../../node_modules/typescript/lib/typescript.js'

const VERSION = '6.0.3'
const PINNED: ReadonlyArray<[string, string]> = [
  ['../../node_modules/typescript/lib/typescript.js', '569177652966bd528c319171c7dd22860dbf72bde116cbc4f644f1d02bb12e39'],
  ['../../node_modules/typescript/package.json', '9332e97c30d3e53ed54910b89207ed657fb444066484df6e5b6965bf130865e9'],
]

for (const [relative, expected] of PINNED) {
  const actual = createHash('sha256').update(readFileSync(path.join(import.meta.dirname, relative))).digest('hex')
  if (actual !== expected) throw new Error(`${relative} is not the reviewed typescript ${VERSION} (sha256 ${actual})`)
}

const ts = (await import('../../node_modules/typescript/lib/typescript.js')).default
if (ts.version !== VERSION) throw new Error(`typescript ${ts.version} is not the reviewed ${VERSION}`)

/** One parse diagnostic, as far as the gate reads it. */
type ParseDiagnostic = { start?: unknown; messageText?: unknown }

/**
 * The parse diagnostics of a source file. parseDiagnostics is internal to TypeScript (not in its types), so it is
 * read through this one shape check (6.14): anything but an array means the file cannot be analysed.
 */
export function diagnosticsOf(sourceFile: object, file: string): ParseDiagnostic[] {
  // Internal field, absent from typescript.d.ts: the shape is checked on the next line.
  const value = (sourceFile as { parseDiagnostics?: unknown }).parseDiagnostics
  if (!Array.isArray(value)) throw new ImportError(file, 1, 'cannot analyse file: the parser reported no diagnostics list')
  return value
}

function sourceFileOf(file: string, text: string): TS.SourceFile {
  return ts.createSourceFile(
    file,
    text,
    { languageVersion: ts.ScriptTarget.Latest, jsDocParsingMode: ts.JSDocParsingMode.ParseNone },
    true,
    ts.ScriptKind.TS,
  )
}

// 6.14: the canary proves at load that parseDiagnostics is still the field this module reads.
if (diagnosticsOf(sourceFileOf('canary.ts', 'import {'), 'canary.ts').length === 0 ||
    diagnosticsOf(sourceFileOf('canary.ts', 'export {};\n'), 'canary.ts').length !== 0) {
  throw new Error('typescript parse diagnostics are not where the gates read them (review addendum 6.14)')
}

/**
 * One file's syntax tree, or ImportError at the first problem: a character outside ASCII and LF first (the text
 * check stays, D37), then a file TypeScript reads as a declaration file (ambient context; 6.11), then the first
 * parse diagnostic at its line.
 */
export function parse(text: string, file: string): TS.SourceFile {
  checkCharacters(text, file)
  const sourceFile = sourceFileOf(file, text)
  // TypeScript also reads names such as x.d.css.ts as declaration files (review P2-1): refuse what it decided.
  if (sourceFile.isDeclarationFile) throw new ImportError(file, 1, 'cannot analyse file: declaration files are not read')
  const first = diagnosticsOf(sourceFile, file)[0]
  if (first === undefined) return sourceFile
  const line = typeof first.start === 'number' ? ts.getLineAndCharacterOfPosition(sourceFile, first.start).line + 1 : 1
  const message = typeof first.messageText === 'string' ? first.messageText : 'syntax error'
  throw new ImportError(file, line, `cannot analyse file: ${message}`)
}

/** One node of the syntax tree, as ts.forEachChild hands it on. */
type SyntaxNode = Parameters<typeof ts.forEachChild>[0]

/** The node type a node test proves: the tree's types are named only through the tests 6.11 allows. */
type Proven<Test> = Test extends (node: SyntaxNode) => node is (infer Kind extends SyntaxNode) ? Kind : never

/** A piece of a template literal: a whole template without substitutions, or its head, a middle or its tail. */
type Piece =
  | Proven<typeof ts.isNoSubstitutionTemplateLiteral>
  | Proven<typeof ts.isTemplateHead>
  | Proven<typeof ts.isTemplateMiddle>
  | Proven<typeof ts.isTemplateTail>

/** A property access, `x.name`, as an expression. */
type Access = Proven<typeof ts.isPropertyAccessExpression>

/** The line of a position, from 1. The file is ASCII and LF only (parse), so it is the hand lexer's line. */
function lineAt(sourceFile: TS.SourceFile, position: number): number {
  return ts.getLineAndCharacterOfPosition(sourceFile, position).line + 1
}

/** ImportError at the line of a position; by default the file cannot be analysed. */
function refuseAt(sourceFile: TS.SourceFile, position: number, message = 'cannot analyse file'): never {
  throw new ImportError(sourceFile.fileName, lineAt(sourceFile, position), message)
}

/** A template piece's raw text, as written between its delimiters; a piece the parser kept none for is refused. */
function rawOf(piece: Piece, refuse: (position: number) => never): string {
  return piece.rawText ?? refuse(piece.end)
}

/** Where a template piece starts: its raw text sits between "`" or "}" and "`" or "${". */
function pieceStart(piece: Piece, refuse: (position: number) => never): number {
  const delimiters = ts.isTemplateHead(piece) || ts.isTemplateMiddle(piece) ? 3 : 2
  return piece.end - rawOf(piece, refuse).length - delimiters
}

/** Where the parser read a regular expression or a piece of a template: its kind and end, by start position. */
type Place = { kind: number; end: number }

/**
 * The start of every regular expression and template piece in the syntax tree, the two places a scanner cannot
 * decide alone: whether a "/" starts a regular expression, and whether a "}" resumes a template. Starts are
 * derived from plain properties (6.11): a regular expression's text is its source, and a template piece's raw
 * text sits between its delimiters (pieceStart).
 */
function placesOf(sourceFile: TS.SourceFile, refuse: (position: number) => never): Map<number, Place> {
  const places = new Map<number, Place>()
  const visit = (node: SyntaxNode): void => {
    if (ts.isRegularExpressionLiteral(node)) {
      places.set(node.end - node.text.length, { kind: node.kind, end: node.end })
    } else if (ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      places.set(pieceStart(node, refuse), { kind: node.kind, end: node.end })
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return places
}

const DIGIT = /[0-9]/
const NUMBER_PART = /[0-9A-Za-z_.]/
const NAME = /^[A-Za-z_$][A-Za-z0-9_$]*$/

/** The hand lexer's tokens of a parsed file, and where each one starts in its text (ascending). */
export type Located = { tokens: Token[]; starts: number[] }

/** tokensOf's work, keeping each token's start, which scanTree needs to place tokens in the syntax tree. */
function readTokens(sourceFile: TS.SourceFile): Located {
  const text = sourceFile.text
  const lineOf = (position: number): number => lineAt(sourceFile, position)
  const refuse = (position: number, message?: string): never => refuseAt(sourceFile, position, message)
  const places = placesOf(sourceFile, refuse)
  const placed = new Set<number>()
  const tokens: Token[] = []
  const starts: number[] = []
  const push = (token: Token, start: number): void => {
    tokens.push(token)
    starts.push(start)
  }
  // The scanner reports an error at its current position; the parse already had none, so any error means this
  // scan went where the parser did not.
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, text, (): never => refuse(scanner.getTokenEnd()))

  /**
   * The hand lexer's tokens for the number the scanner read from start to end. It reads a number greedily from a
   * digit over [0-9A-Za-z_.] (so 1e-5 is "1e", "-", "5", .5 is ".", "5", and 1..toString one token), which may
   * run past the scanner's token: the end it reached is returned, and the scanner's tokens up to there are skipped.
   */
  const splitNumber = (start: number, end: number, line: number): number => {
    let at = start
    while (at < end) {
      const character = text.charAt(at)
      if (DIGIT.test(character)) {
        let stop = at
        while (stop < text.length && NUMBER_PART.test(text.charAt(stop))) stop += 1
        push({ type: 'number', value: text.slice(at, stop), line }, at)
        at = stop
      } else if (character === '.' || character === '+' || character === '-') {
        push({ type: 'punctuation', value: character, line }, at)
        at += 1
      } else {
        refuse(at)
      }
    }
    return at
  }

  let swallowedTo = 0
  for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scanner.scan()) {
    const start = scanner.getTokenStart()
    if (start < swallowedTo) {
      // Inside a number the hand lexer read further than the scanner; a token that runs past it cannot be placed.
      if (scanner.getTokenEnd() > swallowedTo) refuse(start)
      continue
    }
    const place = places.get(start)
    if (place !== undefined) {
      if (kind === ts.SyntaxKind.SlashToken || kind === ts.SyntaxKind.SlashEqualsToken) {
        kind = scanner.reScanSlashToken()
      } else if (kind === ts.SyntaxKind.CloseBraceToken) {
        // true: template text gives no token, and an escape the parser allows in a tagged template is no error here.
        kind = scanner.reScanTemplateToken(true)
      }
      if (kind !== place.kind || scanner.getTokenEnd() !== place.end) refuse(start)
      placed.add(start)
      continue
    }
    const line = lineOf(start)
    const raw = scanner.getTokenText()
    if (kind === ts.SyntaxKind.StringLiteral) {
      push({ type: 'string', value: scanner.getTokenValue(), line }, start)
    } else if (kind === ts.SyntaxKind.NumericLiteral || kind === ts.SyntaxKind.BigIntLiteral) {
      swallowedTo = splitNumber(start, scanner.getTokenEnd(), line)
    } else if (
      kind === ts.SyntaxKind.Identifier || kind === ts.SyntaxKind.PrivateIdentifier ||
      (kind >= ts.SyntaxKind.FirstKeyword && kind <= ts.SyntaxKind.LastKeyword)
    ) {
      // The hand lexer refuses a backslash in code (a unicode escape could hide a name); kept until step 6.
      if (raw.includes('\\')) refuse(start, 'backslash outside a string')
      const isPrivate = kind === ts.SyntaxKind.PrivateIdentifier
      const name = isPrivate ? raw.slice(1) : raw
      if (!NAME.test(name)) refuse(start)
      if (isPrivate) push({ type: 'punctuation', value: '#', line }, start)
      push({ type: 'identifier', value: name, line }, isPrivate ? start + 1 : start)
    } else if (kind >= ts.SyntaxKind.FirstPunctuation && kind <= ts.SyntaxKind.LastPunctuation) {
      for (let offset = 0; offset < raw.length; offset += 1) push({ type: 'punctuation', value: raw.charAt(offset), line }, start + offset)
    } else {
      refuse(start)
    }
  }
  const unplaced = [...places.keys()].filter((start) => !placed.has(start))
  if (unplaced.length > 0) refuse(Math.min(...unplaced))
  return { tokens, starts }
}

/**
 * V-6 step 2: the token stream of a parsed file, exactly as the retired hand lexer gave it, read
 * by the parser's own scanner (ts.createScanner) and guided by the syntax tree where a scanner cannot decide
 * alone. The hand lexer's shape is kept on purpose, since G6's exception fingerprints hash it: keywords are
 * identifiers, every punctuator is split into single characters, regular expressions and template text give no
 * token, strings are cooked, and numbers are cut where the hand lexer's greedy reader cuts them. A name written
 * with a backslash escape is refused as the hand lexer refuses it. Anything the scanner reports, or any token
 * this function cannot place, is ImportError: the file cannot be analysed. Every gate reads it (imports.ts tokenize).
 */
export function tokensOf(sourceFile: TS.SourceFile): Token[] {
  return readTokens(sourceFile).tokens
}

/** Is the node the identifier `name`? escapedText is a plain property; no name tested here starts with "__". */
function isNamed(node: SyntaxNode, name: string): boolean {
  return ts.isIdentifier(node) && node.escapedText === name
}

/** TypeScript escapes a leading pair of underscores with one extra underscore in escapedText. */
function identifierText(node: SyntaxNode): string | undefined {
  if (!ts.isIdentifier(node)) return undefined
  const word = node.escapedText
  if (typeof word !== 'string') throw new Error('cannot analyse identifier spelling')
  return word.startsWith('___') ? word.slice(1) : word
}

/** The one argument of a plain call (or `new`) of `callee`: no "?.", no type arguments, no trailing comma. */
function soleArgument(callee: Access): SyntaxNode | undefined {
  const call = callee.parent
  if (ts.isCallExpression(call)) {
    if (call.questionDotToken !== undefined) return undefined
  } else if (!ts.isNewExpression(call)) {
    return undefined
  }
  const list = call.arguments
  if (call.expression !== callee || call.typeArguments !== undefined || list === undefined || list.length !== 1 || list.hasTrailingComma) {
    return undefined
  }
  return list[0]
}

/**
 * J06: `.prepare` in the one exact shape `(checkedSql: string) => <db>.prepare(checkedSql)`: an arrow whose only
 * parameter is checkedSql typed string (nothing else on it, no return type) and whose whole body is the call, on a
 * receiver of one name. Stricter than the hand scanner's token window only after the call (design J9).
 */
function isCheckedPrepare(access: Access, checkedParameter: (node: SyntaxNode) => boolean): boolean {
  const call = access.parent
  const arrow = call.parent
  const argument = soleArgument(access)
  const receiver = access.expression.kind
  if (!ts.isCallExpression(call) || !ts.isArrowFunction(arrow) || arrow.body !== call || arrow.type !== undefined) return false
  if (argument === undefined || !checkedParameter(argument) || access.questionDotToken !== undefined) return false
  if (receiver !== ts.SyntaxKind.Identifier && (receiver < ts.SyntaxKind.FirstKeyword || receiver > ts.SyntaxKind.LastKeyword)) return false
  const parameters = arrow.parameters
  const [parameter] = parameters
  return parameter !== undefined && parameters.length === 1 && !parameters.hasTrailingComma &&
    checkedParameter(parameter.name) && parameter.type?.kind === ts.SyntaxKind.StringKeyword &&
    parameter.modifiers === undefined && parameter.dotDotDotToken === undefined &&
    parameter.questionToken === undefined && parameter.initializer === undefined
}

/**
 * What the reader made of one `import` or `export` keyword, by the keyword's start: an accepted reference (none
 * for import.meta) and the end of the statement part the keyword walk then skips, or a refusal in the hand
 * scanner's words.
 */
export type Keyword = { ref: ImportRef | null; skip: number } | { refusal: string }

/** The index of the first token that starts at or after `position`; tokens.length when none does. */
function firstTokenAt(starts: number[], position: number): number {
  let low = 0
  let high = starts.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (elementAt(starts, middle) < position) low = middle + 1
    else high = middle
  }
  return low
}

function isPunctuation(token: Token | undefined, value: string): boolean {
  return token?.type === 'punctuation' && token.value === value
}

/**
 * J3: the import and re-export references in source order, from the keywords the syntax tree classified. This
 * walk is also the text tripwire (D37): an `import` the tree did not account for, a `from '<string>'` outside an
 * accepted statement and `require(` each fail in the hand scanner's words, so syntax the reader does not know
 * fails closed. As in the hand scanner, a name after "." is a property and the clause of an accepted statement
 * (up to its specifier) is skipped; unlike it (step 4, #144), the last dot of a spread is not a member access, so
 * `...import(` and `...require(` are read. Step 4 (review P3-1): a keyword the tree classified that the walk never
 * reached (a skip swallowed it, or a dot hid it) fails closed as an unrecognised import, so no reference the tree
 * found can be dropped. Exported for its test only.
 */
export function refsOf(file: string, located: Located, keywords: Map<number, Keyword>): ImportRef[] {
  const { tokens, starts } = located
  const refs: ImportRef[] = []
  const reached = new Set<number>()
  let skipTo = 0
  for (const [index, token] of tokens.entries()) {
    const start = elementAt(starts, index)
    const next = tokens[index + 1]
    if (token.type !== 'identifier' || start < skipTo || isAfterDot(tokens, index)) continue
    if (token.value === 'import' || token.value === 'export') {
      const found = keywords.get(start)
      if (found === undefined && token.value === 'import') {
        throw new ImportError(file, token.line, isPunctuation(next, '(') ? 'non-literal dynamic import' : 'unrecognised import')
      }
      if (found === undefined) continue
      reached.add(start)
      if ('refusal' in found) throw new ImportError(file, token.line, found.refusal)
      if (found.ref !== null) refs.push(found.ref)
      skipTo = found.skip
    } else if (token.value === 'from' && next?.type === 'string') {
      throw new ImportError(file, token.line, 'unrecognised import or export')
    } else if (token.value === 'require' && isPunctuation(next, '(')) {
      throw new ImportError(file, token.line, 'require is not allowed')
    }
  }
  const missed = [...keywords.keys()].filter((start) => !reached.has(start)).sort((left, right) => left - right)[0]
  if (missed !== undefined) {
    const token = tokens[firstTokenAt(starts, missed)]
    throw new ImportError(file, token?.line ?? 1, 'unrecognised import')
  }
  return refs
}

/** A finding of the tree at a position: the hand scanner reports in source order, so findings are sorted by it. */
type Placed<Value> = { start: number; value: Value }

function byStart(left: { start: number }, right: { start: number }): number {
  return left.start - right.start
}

/**
 * V-6 step 3: what the retired hand scanner read from one file, read from its syntax tree, with the same
 * results, refusals, messages and lines (held side by side by an equivalence test until step 5).
 * - Refs (J3): import declarations, `export ... from`, `import('<string>')` and `import('<string>')` types, each
 *   recognised by node kind. Refused by name: `import x = ...` (an import-equals declaration), `import defer`, a
 *   dynamic import with type arguments ("unrecognised import"), one with anything but exactly one string
 *   ("non-literal dynamic import"), and `import.<name>` other than import.meta. `export * as "ns" from` is left
 *   to the tripwire in refsOf, which refuses it as the hand scanner does.
 * - Hazards (J5) stay on the token stream (scanned.ts findHazards); the regular expressions (J6) come from the
 *   tree.
 * - SQL (J7, J8): a template tagged by `sql` or `<x>.sql`, without type arguments, is an SQL template (each `${}`
 *   read as "?"); any other tagged template is a misuse (otherTag, at most one per line, as the hand scanner); a
 *   `sql` property that is not such a tag is a misuse; so is every 'sql' string token.
 * - Calls (J9): every `.exec` and `.prepare` property, and every 'exec' or 'prepare' string token; the argument
 *   only for a plain call with one string literal; `checked` only for J06's exact shape (isCheckedPrepare).
 */
export const legacyScanTree = function scanTree(sourceFile: TS.SourceFile): Scanned {
  return readTree(sourceFile, legacyNames)
}

/** The repository facade keeps the existing literal union for call.name. */
function repositoryNames(): SqlNames<LegacyCallName> {
  const bindings = repositoryPolicy().library.node.bindings
  const { execute, prepare } = bindings
  if (execute !== 'exec' || prepare !== 'prepare') throw new Error('unsupported Library scanner call names')
  return configuredSqlNames<LegacyCallName>({ ...bindings, execute, prepare })
}

let namesForRepository: SqlNames<LegacyCallName> | undefined
export function scanTree(sourceFile: TS.SourceFile): Scanned {
  namesForRepository ??= repositoryNames()
  return readBoundTree(sourceFile, namesForRepository)
}

type TreeNames<Name extends string> = {
  tag(node: SyntaxNode): boolean
  property(node: SyntaxNode): string | undefined
  checkedParameter(node: SyntaxNode): boolean
  member: SqlNames<Name>['member']
}

// Keep the original AST predicates on the legacy path for the full Step 2 comparison.
const legacyNames: TreeNames<LegacyCallName> = {
  tag: (node) => isNamed(node, 'sql') || (ts.isPropertyAccessExpression(node) && isNamed(node.name, 'sql')),
  property: (node) => (['sql', 'exec', 'prepare'] as const).find((candidate) => isNamed(node, candidate)),
  checkedParameter: (node) => isNamed(node, 'checkedSql'),
  member(word) {
    if (word === 'sql') return { kind: 'tag' }
    if (word === 'prepare') return { kind: 'prepare', name: word }
    if (word === 'exec') return { kind: 'execute', name: word }
    return undefined
  },
}

/** This adapter alone translates parser identifiers for the configured SQL bindings. */
export function readBoundTree<Name extends string>(sourceFile: TS.SourceFile, names: SqlNames<Name>): Scanned<Name> {
  return readTree(sourceFile, {
    property: identifierText,
    tag(node) {
      const word = identifierText(ts.isPropertyAccessExpression(node) ? node.name : node)
      return word !== undefined && names.member(word)?.kind === 'tag'
    },
    checkedParameter(node) {
      const word = identifierText(node)
      return word !== undefined && names.checkedParameter(word)
    },
    member: names.member,
  })
}

/** Source ordering, call shape and parsing are independent of the chosen bindings. */
function readTree<Name extends string>(sourceFile: TS.SourceFile, names: TreeNames<Name>): Scanned<Name> {
  const located = readTokens(sourceFile)
  const { tokens, starts } = located
  const lineOf = (position: number): number => lineAt(sourceFile, position)
  const refuse = (position: number): never => refuseAt(sourceFile, position)
  const keywords = new Map<number, Keyword>()
  const regexStarts: number[] = []
  const templates: Array<{ start: number; end: number; text: string }> = []
  // value: true for a template with another tag (otherTag), false for a misused sql property.
  const misuses: Placed<boolean>[] = []
  const calls: Placed<Omit<Call<Name>, 'line'>>[] = []

  /**
   * The start of the first `import` or `export` token inside the node, from `from` on: its keyword. A declaration
   * passes the end of its modifiers, so a decorator's own `import` is never taken for the keyword (review P3-1).
   */
  const keywordOf = (node: SyntaxNode, keyword: 'import' | 'export', from = node.pos): number => {
    for (let index = firstTokenAt(starts, from); index < tokens.length; index += 1) {
      const start = elementAt(starts, index)
      if (start >= node.end) break
      const token = elementAt(tokens, index)
      if (token.type === 'identifier' && token.value === keyword) return start
    }
    return refuse(node.pos)
  }
  const accept = (start: number, specifier: string, typeOnly: boolean, kind: ImportRef['kind'], skip: number): void => {
    keywords.set(start, { ref: { specifier, line: lineOf(start), typeOnly, kind }, skip })
  }

  const readImport = (node: Proven<typeof ts.isImportDeclaration>): void => {
    const start = keywordOf(node, 'import', node.modifiers?.end)
    const specifier = node.moduleSpecifier
    const clause = node.importClause
    // Step 4 (review P3-1): a decorator or any other modifier on an import is not TypeScript the gates accept.
    if (node.modifiers !== undefined || !ts.isStringLiteral(specifier) || clause?.phaseModifier === ts.SyntaxKind.DeferKeyword) {
      keywords.set(start, { refusal: 'unrecognised import' })
    } else if (clause === undefined) {
      accept(start, specifier.text, false, 'side-effect', specifier.end)
    } else {
      accept(start, specifier.text, clause.phaseModifier === ts.SyntaxKind.TypeKeyword, 'import', specifier.end)
    }
  }
  const readExport = (node: Proven<typeof ts.isExportDeclaration>): void => {
    const specifier = node.moduleSpecifier
    const clause = node.exportClause
    const stringName = clause !== undefined && ts.isNamespaceExport(clause) && !ts.isIdentifier(clause.name)
    if (node.modifiers !== undefined) {
      // Step 4 (review P3-1): a decorated export declaration, refused as the hand scanner words an unknown form.
      keywords.set(keywordOf(node, 'export', node.modifiers.end), { refusal: 'unrecognised import or export' })
      return
    }
    if (specifier === undefined || !ts.isStringLiteral(specifier) || stringName) return
    const start = keywordOf(node, 'export')
    accept(start, specifier.text, node.isTypeOnly, 'export', specifier.end)
  }
  const readImportCall = (node: Proven<typeof ts.isCallExpression>): void => {
    const start = keywordOf(node, 'import')
    const list = node.arguments
    const [argument] = list
    if (node.typeArguments !== undefined) {
      keywords.set(start, { refusal: 'unrecognised import' })
    } else if (argument !== undefined && list.length === 1 && !list.hasTrailingComma && ts.isStringLiteral(argument)) {
      accept(start, argument.text, false, 'dynamic', start)
    } else {
      keywords.set(start, { refusal: 'non-literal dynamic import' })
    }
  }
  const readImportType = (node: Proven<typeof ts.isImportTypeNode>): void => {
    const start = keywordOf(node, 'import')
    const literal = ts.isLiteralTypeNode(node.argument) ? node.argument.literal : undefined
    if (literal !== undefined && ts.isStringLiteral(literal) && node.attributes === undefined) {
      accept(start, literal.text, false, 'dynamic', start)
    } else {
      keywords.set(start, { refusal: 'non-literal dynamic import' })
    }
  }
  const readTaggedTemplate = (node: Proven<typeof ts.isTaggedTemplateExpression>): void => {
    const { tag, template } = node
    const sql = node.typeArguments === undefined && names.tag(tag)
    if (ts.isNoSubstitutionTemplateLiteral(template)) {
      const start = pieceStart(template, refuse)
      if (sql) templates.push({ start, end: template.end, text: rawOf(template, refuse) })
      else misuses.push({ start, value: true })
      return
    }
    const start = pieceStart(template.head, refuse)
    const text = [rawOf(template.head, refuse), ...template.templateSpans.map((span) => `?${rawOf(span.literal, refuse)}`)].join('')
    if (sql) templates.push({ start, end: template.end, text })
    else misuses.push({ start, value: true })
  }
  const readMember = (node: Access | Proven<typeof ts.isQualifiedName>, name: SyntaxNode): void => {
    const word = names.property(name)
    if (word === undefined) return
    const member = names.member(word)
    if (member === undefined) return
    const start = name.end - word.length
    const access = ts.isPropertyAccessExpression(node) ? node : undefined
    if (member.kind === 'tag') {
      const parent = node.parent
      const isTag = access !== undefined && ts.isTaggedTemplateExpression(parent) && parent.tag === access && parent.typeArguments === undefined
      if (!isTag) misuses.push({ start, value: false })
      return
    }
    const argument = access === undefined ? undefined : soleArgument(access)
    const arg = argument !== undefined && ts.isStringLiteral(argument) ? argument.text : null
    const checked = member.kind === 'prepare' && access !== undefined && isCheckedPrepare(access, names.checkedParameter)
    calls.push({ start, value: { name: member.name, arg, checked } })
  }

  const visit = (node: SyntaxNode): void => {
    if (ts.isImportDeclaration(node)) readImport(node)
    else if (ts.isImportEqualsDeclaration(node)) keywords.set(keywordOf(node, 'import', node.modifiers?.end), { refusal: 'unrecognised import' })
    else if (ts.isExportDeclaration(node)) readExport(node)
    else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) readImportCall(node)
    else if (ts.isImportTypeNode(node)) readImportType(node)
    else if (ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword) {
      const start = keywordOf(node, 'import')
      keywords.set(start, isNamed(node.name, 'meta') ? { ref: null, skip: start } : { refusal: 'unrecognised import' })
    } else if (ts.isTaggedTemplateExpression(node)) readTaggedTemplate(node)
    else if (ts.isPropertyAccessExpression(node)) readMember(node, node.name)
    else if (ts.isQualifiedName(node)) readMember(node, node.right)
    else if (ts.isRegularExpressionLiteral(node)) regexStarts.push(node.end - node.text.length)
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)

  const refs = refsOf(sourceFile.fileName, located, keywords)
  const hazards = findHazards(tokens, regexStarts.sort((left, right) => left - right).map(lineOf))

  for (const [index, token] of tokens.entries()) {
    if (token.type !== 'string') continue
    const member = names.member(token.value)
    if (member && member.kind !== 'tag') {
      calls.push({ start: elementAt(starts, index), value: { name: member.name, arg: null, checked: false } })
    }
  }
  const sqlMisuses: SqlMisuse[] = []
  for (const { start, value: otherTag } of misuses.sort(byStart)) {
    const line = lineOf(start)
    if (!otherTag) sqlMisuses.push({ line })
    else if (!sqlMisuses.some((misuse) => misuse.line === line)) sqlMisuses.push({ line, otherTag: true })
  }
  for (const token of tokens) {
    if (token.type === 'string' && names.member(token.value)?.kind === 'tag') sqlMisuses.push({ line: token.line })
  }
  sqlMisuses.sort((left, right) => left.line - right.line)

  return {
    refs,
    hazards,
    // The hand scanner records a template when it closes, so a template inside another comes first.
    sqlTemplates: templates.sort((left, right) => left.end - right.end).map(({ start, text }) => ({ line: lineOf(start), text })),
    sqlMisuses,
    calls: calls.sort(byStart).map(({ start, value }) => ({ line: lineOf(start), name: value.name, arg: value.arg, checked: value.checked })),
  }
}
