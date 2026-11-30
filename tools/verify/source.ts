// V-6 step 1 (D52, D53): the one module that loads the TypeScript parser, under the review addendum's conditions
// 6.11-6.14 (docs/security/typescript-review-addendum-v6.md). It checks the SHA-256 of lib/typescript.js and
// its package.json before loading them (6.13, in-process: CI and the VM runner check them too), loads the file
// by its explicit relative path (6.12), refuses any other version, and proves at load that parse diagnostics can
// be read (6.14). parse() turns one file's text into a syntax tree or throws ImportError, as the scanner does;
// no gate uses it yet.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { ImportError, checkCharacters } from './imports.ts'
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
