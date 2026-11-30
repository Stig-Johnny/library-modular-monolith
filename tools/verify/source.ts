// V-6 step 1 (D52, D53): the one module that loads the TypeScript parser, under the review addendum's conditions
// 6.11-6.14 (docs/security/typescript-review-addendum-v6.md). It checks the SHA-256 of lib/typescript.js and
// its package.json before loading them (6.13, in-process: CI and the VM runner check them too), loads the file
// by its explicit relative path (6.12), refuses any other version, and proves at load that parse diagnostics can
// be read (6.14). parse() turns one file's text into a syntax tree or throws ImportError, as the scanner does;
// tokensOf() (step 2) reads that tree's token stream in the hand lexer's shape. No gate uses either yet.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { ImportError, checkCharacters, type Token } from './imports.ts'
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

/** Where the parser read a regular expression or a piece of a template: its kind and end, by start position. */
type Place = { kind: number; end: number }

/**
 * The start of every regular expression and template piece in the syntax tree, the two places a scanner cannot
 * decide alone: whether a "/" starts a regular expression, and whether a "}" resumes a template. Starts are
 * derived from plain properties (6.11): a regular expression's text is its source, and a template piece's raw
 * text sits between "`" or "}" and "`" or "${".
 */
function placesOf(sourceFile: TS.SourceFile, refuse: (position: number) => never): Map<number, Place> {
  const places = new Map<number, Place>()
  const visit = (node: SyntaxNode): void => {
    if (ts.isRegularExpressionLiteral(node)) {
      places.set(node.end - node.text.length, { kind: node.kind, end: node.end })
    } else if (ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      const raw = node.rawText
      if (raw === undefined) return refuse(node.end)
      const delimiters = ts.isTemplateHead(node) || ts.isTemplateMiddle(node) ? 3 : 2
      places.set(node.end - raw.length - delimiters, { kind: node.kind, end: node.end })
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return places
}

const DIGIT = /[0-9]/
const NUMBER_PART = /[0-9A-Za-z_.]/
const NAME = /^[A-Za-z_$][A-Za-z0-9_$]*$/

/**
 * V-6 step 2: the token stream of a parsed file, exactly as the hand lexer (imports.ts tokenize) gives it, read
 * by the parser's own scanner (ts.createScanner) and guided by the syntax tree where a scanner cannot decide
 * alone. The hand lexer's shape is kept on purpose, since G6's exception fingerprints hash it: keywords are
 * identifiers, every punctuator is split into single characters, regular expressions and template text give no
 * token, strings are cooked, and numbers are cut where the hand lexer's greedy reader cuts them. A name written
 * with a backslash escape is refused as the hand lexer refuses it. Anything the scanner reports, or any token
 * this function cannot place, is ImportError: the file cannot be analysed. No gate reads it yet (step 4 switches).
 */
export function tokensOf(sourceFile: TS.SourceFile): Token[] {
  const file = sourceFile.fileName
  const text = sourceFile.text
  const lineOf = (position: number): number => ts.getLineAndCharacterOfPosition(sourceFile, position).line + 1
  const refuse = (position: number, message = 'cannot analyse file'): never => {
    throw new ImportError(file, lineOf(position), message)
  }
  const places = placesOf(sourceFile, refuse)
  const placed = new Set<number>()
  const tokens: Token[] = []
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
        tokens.push({ type: 'number', value: text.slice(at, stop), line })
        at = stop
      } else if (character === '.' || character === '+' || character === '-') {
        tokens.push({ type: 'punctuation', value: character, line })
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
      tokens.push({ type: 'string', value: scanner.getTokenValue(), line })
    } else if (kind === ts.SyntaxKind.NumericLiteral || kind === ts.SyntaxKind.BigIntLiteral) {
      swallowedTo = splitNumber(start, scanner.getTokenEnd(), line)
    } else if (
      kind === ts.SyntaxKind.Identifier || kind === ts.SyntaxKind.PrivateIdentifier ||
      (kind >= ts.SyntaxKind.FirstKeyword && kind <= ts.SyntaxKind.LastKeyword)
    ) {
      // The hand lexer refuses a backslash in code (a unicode escape could hide a name); kept until step 6.
      if (raw.includes('\\')) refuse(start, 'backslash outside a string')
      const name = kind === ts.SyntaxKind.PrivateIdentifier ? raw.slice(1) : raw
      if (!NAME.test(name)) refuse(start)
      if (kind === ts.SyntaxKind.PrivateIdentifier) tokens.push({ type: 'punctuation', value: '#', line })
      tokens.push({ type: 'identifier', value: name, line })
    } else if (kind >= ts.SyntaxKind.FirstPunctuation && kind <= ts.SyntaxKind.LastPunctuation) {
      for (const character of raw) tokens.push({ type: 'punctuation', value: character, line })
    } else {
      refuse(start)
    }
  }
  const unplaced = [...places.keys()].filter((start) => !placed.has(start))
  if (unplaced.length > 0) refuse(Math.min(...unplaced))
  return tokens
}
