import type { Row, SqlValue, Statement } from './statement.ts'

export type SqlResult = {
  rows: Row[]
  changes: number
}

export class SqlCapabilityError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SqlCapabilityError'
  }
}

type SqlToken = {
  kind: 'word' | 'string' | 'number' | 'placeholder' | 'punct'
  value: string
}

const BACKSLASH = String.fromCharCode(92)

function isWordStart(character: string): boolean {
  return (
    (character >= 'A' && character <= 'Z') ||
    (character >= 'a' && character <= 'z') ||
    character === '_'
  )
}

function isWordPart(character: string): boolean {
  return (
    isWordStart(character) ||
    (character >= '0' && character <= '9') ||
    character === '$'
  )
}

function isDigit(character: string): boolean {
  return character >= '0' && character <= '9'
}

function isNumberPart(character: string): boolean {
  return isDigit(character) || isWordPart(character) || character === '.'
}

function isSpace(character: string): boolean {
  return (
    character === ' ' ||
    character === '\t' ||
    character === '\n' ||
    character === '\r' ||
    character === '\f' ||
    character === '\v'
  )
}

function tokenize(text: string): SqlToken[] {
  if (text.includes(BACKSLASH)) {
    throw new SqlCapabilityError('cannot analyse: backslash')
  }

  const tokens: SqlToken[] = []
  let index = 0

  while (index < text.length) {
    const character = text[index]

    if (isSpace(character)) {
      index += 1
      continue
    }
    if (character === '-' && text[index + 1] === '-') {
      throw new SqlCapabilityError('cannot analyse: comment')
    }
    if (character === '/' && text[index + 1] === '*') {
      throw new SqlCapabilityError('cannot analyse: comment')
    }
    if (character === '"' || character === '`' || character === '[') {
      throw new SqlCapabilityError('cannot analyse: quoted identifier')
    }
    if (character === "'") {
      index += 1
      let value = ''
      let closed = false
      while (index < text.length) {
        const current = text[index]
        if (current === "'") {
          if (text[index + 1] === "'") {
            value += "'"
            index += 2
            continue
          }
          index += 1
          closed = true
          break
        }
        value += current
        index += 1
      }
      if (!closed) throw new SqlCapabilityError('cannot analyse: statement')
      tokens.push({ kind: 'string', value })
      continue
    }
    if (character === '?') {
      tokens.push({ kind: 'placeholder', value: '?' })
      index += 1
      continue
    }
    if (isWordStart(character)) {
      let value = ''
      while (index < text.length && isWordPart(text[index])) {
        value += text[index]
        index += 1
      }
      tokens.push({ kind: 'word', value })
      continue
    }
    if (isDigit(character)) {
      let value = ''
      while (index < text.length && isNumberPart(text[index])) {
        value += text[index]
        index += 1
      }
      tokens.push({ kind: 'number', value })
      continue
    }
    tokens.push({ kind: 'punct', value: character })
    index += 1
  }

  return tokens
}

function wordsIn(text: string): string[] {
  const words: string[] = []
  let index = 0
  while (index < text.length) {
    if (!isWordStart(text[index])) {
      index += 1
      continue
    }
    let word = ''
    while (index < text.length && isWordPart(text[index])) {
      word += text[index]
      index += 1
    }
    words.push(word)
  }
  return words
}

function checkBannedWord(word: string): void {
  const lower = word.toLowerCase()
  if (lower === 'attach') throw new SqlCapabilityError('statement may not use ATTACH')
  if (lower === 'detach') throw new SqlCapabilityError('statement may not use DETACH')
  if (lower === 'pragma') throw new SqlCapabilityError('statement may not use PRAGMA')
  if (lower === 'load_extension') {
    throw new SqlCapabilityError('statement may not use load_extension')
  }
}

function isPunctuation(token: SqlToken | undefined, value: string): boolean {
  return token !== undefined && token.kind === 'punct' && token.value === value
}

function isWord(token: SqlToken | undefined, value?: string): boolean {
  return (
    token !== undefined &&
    token.kind === 'word' &&
    (value === undefined || token.value.toLowerCase() === value)
  )
}

function skipParens(tokens: readonly SqlToken[], open: number): number {
  let depth = 0
  for (let index = open; index < tokens.length; index += 1) {
    if (isPunctuation(tokens[index], '(')) depth += 1
    else if (isPunctuation(tokens[index], ')')) {
      depth -= 1
      if (depth === 0) return index + 1
    }
  }
  return -1
}

function readWithNames(tokens: readonly SqlToken[]): string[] {
  const names: string[] = []
  let index = 1
  if (isWord(tokens[index], 'recursive')) index += 1

  while (index < tokens.length) {
    const name = tokens[index]
    if (!isWord(name)) break
    let next = index + 1
    if (isPunctuation(tokens[next], '(')) {
      const afterColumns = skipParens(tokens, next)
      if (afterColumns === -1) break
      next = afterColumns
    }
    if (!isWord(tokens[next], 'as') || !isPunctuation(tokens[next + 1], '(')) break
    names.push(name.value.toLowerCase())
    const end = skipParens(tokens, next + 1)
    if (end === -1) break
    index = end
    if (isPunctuation(tokens[index], ',')) {
      index += 1
      continue
    }
    break
  }

  return names
}

function lowerSet(names: readonly string[]): Set<string> {
  const result = new Set<string>()
  for (const name of names) result.add(name.toLowerCase())
  return result
}

function checkSql(
  text: string,
  owner: string,
  ownTables: ReadonlySet<string>,
  allTables: ReadonlySet<string>,
): string {
  const tokens = tokenize(text)

  for (const token of tokens) {
    if (token.kind === 'word') {
      checkBannedWord(token.value)
    } else if (token.kind === 'string') {
      for (const word of wordsIn(token.value)) checkBannedWord(word)
    }
  }

  for (const token of tokens) {
    if (isPunctuation(token, ';')) {
      throw new SqlCapabilityError('cannot analyse: semicolon')
    }
  }

  const first = tokens[0]
  const allowed = ['select', 'insert', 'update', 'delete', 'with']
  if (first === undefined || first.kind !== 'word' || !allowed.includes(first.value.toLowerCase())) {
    throw new SqlCapabilityError(
      'statement must start with SELECT, INSERT, UPDATE, DELETE or WITH',
    )
  }
  const firstWord = first.value.toLowerCase()

  const cteNames = new Set<string>()
  if (firstWord === 'with') {
    for (const name of readWithNames(tokens)) {
      if (allTables.has(name)) {
        throw new SqlCapabilityError(`WITH name shadows a table: ${name}`)
      }
      cteNames.add(name)
    }
  }

  for (const token of tokens) {
    if (token.kind !== 'word') continue
    const name = token.value.toLowerCase()
    if (name.startsWith('sqlite_')) {
      if (!ownTables.has(name)) {
        throw new SqlCapabilityError(`table not owned by ${owner}: ${name}`)
      }
      continue
    }
    if (!allTables.has(name)) continue
    if (ownTables.has(name)) continue
    if (cteNames.has(name)) continue
    throw new SqlCapabilityError(`table not owned by ${owner}: ${name}`)
  }

  return firstWord
}

function joinText(strings: TemplateStringsArray): string {
  let text = strings[0]
  for (let index = 1; index < strings.length; index += 1) {
    text += '?' + strings[index]
  }
  return text
}

export function createOwnerSql(options: {
  owner: string
  ownTables: readonly string[]
  allTables: readonly string[]
  prepareChecked: (checkedSql: string) => Statement
}): { sql(strings: TemplateStringsArray, ...values: SqlValue[]): SqlResult } {
  const ownTables = lowerSet(options.ownTables)
  const allTables = lowerSet(options.allTables)

  return {
    sql(strings: TemplateStringsArray, ...values: SqlValue[]): SqlResult {
      const text = joinText(strings)
      const firstWord = checkSql(text, options.owner, ownTables, allTables)
      const statement = options.prepareChecked(text)
      if (firstWord === 'select' || firstWord === 'with') {
        return { rows: statement.all(...values), changes: 0 }
      }
      const result = statement.run(...values)
      return { rows: [], changes: Number(result.changes) }
    },
  }
}
