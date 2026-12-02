import { readFileSync } from 'node:fs'
import { tokenize } from '../imports.ts'
import type { Token } from '../scanned.ts'

// Keys are identifier tokens; event names are string tokens whose value is an identifier.
const EVENT_NAME = /^[A-Za-z][A-Za-z0-9_]*$/

type EventEntry = { name: string; line: number }
export type SectionEntry = { component: string; line: number; events: EventEntry[] }
export type Manifest = { publishes: SectionEntry[]; handles: SectionEntry[] }

export class ManifestShapeError extends Error {
  line: number

  constructor(line: number, declaration: string) {
    super(`${declaration} not in the accepted shape`)
    this.name = 'ManifestShapeError'
    this.line = line
  }
}

export type Cursor = { tokens: Token[]; index: number; declaration: string }

export function current(cursor: Cursor): Token | undefined {
  return cursor.tokens[cursor.index]
}

export function failure(cursor: Cursor): never {
  const token = cursor.tokens[cursor.index] ?? cursor.tokens[cursor.tokens.length - 1]
  throw new ManifestShapeError(token === undefined ? 1 : token.line, cursor.declaration)
}

export function isPunctuation(token: Token | undefined, value: string): boolean {
  return token !== undefined && token.type === 'punctuation' && token.value === value
}

function isString(token: Token | undefined): token is Extract<Token, { type: 'string' }> {
  return token !== undefined && token.type === 'string'
}

export function takePunctuation(cursor: Cursor, value: string): void {
  const token = current(cursor)
  if (!isPunctuation(token, value)) failure(cursor)
  cursor.index += 1
}

export function takeIdentifier(cursor: Cursor, value?: string): Token {
  const token = current(cursor)
  if (
    token === undefined ||
    token.type !== 'identifier' ||
    (value !== undefined && token.value !== value)
  ) {
    failure(cursor)
  }
  cursor.index += 1
  return token
}

function takeString(cursor: Cursor): Token & { type: 'string' } {
  const token = current(cursor)
  if (!isString(token)) failure(cursor)
  cursor.index += 1
  return token
}

/** Parse one publishes/handles object: { id: ['Event', ...], ... } with optional trailing commas. */
export function parseSection(cursor: Cursor): SectionEntry[] {
  takePunctuation(cursor, '{')
  const entries: SectionEntry[] = []

  if (isPunctuation(current(cursor), '}')) {
    cursor.index += 1
    return entries
  }

  while (true) {
    const key = takeIdentifier(cursor)
    takePunctuation(cursor, ':')
    takePunctuation(cursor, '[')

    const events: EventEntry[] = []
    if (!isPunctuation(current(cursor), ']')) {
      while (true) {
        const event = takeString(cursor)
        if (!EVENT_NAME.test(event.value)) throw new ManifestShapeError(event.line, cursor.declaration)
        events.push({ name: event.value, line: event.line })
        if (isPunctuation(current(cursor), ',')) {
          cursor.index += 1
          if (isPunctuation(current(cursor), ']')) break
          continue
        }
        break
      }
    }
    takePunctuation(cursor, ']')
    entries.push({ component: key.value, line: key.line, events })

    if (isPunctuation(current(cursor), ',')) {
      cursor.index += 1
      if (isPunctuation(current(cursor), '}')) break
      continue
    }
    break
  }

  takePunctuation(cursor, '}')
  return entries
}

export function manifestTokens(file: string, declaration: string): Token[] {
  const source = readFileSync(file, 'utf8')
  const backtick = source.indexOf('`')
  if (backtick !== -1) {
    throw new ManifestShapeError(source.slice(0, backtick).split('\n').length, declaration)
  }
  return tokenize(source, file)
}
