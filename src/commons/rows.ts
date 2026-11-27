import type { Row, SqlValue } from './statement.ts'

export class RowShapeError extends Error {
  constructor(column: string, expected: string, found: unknown) {
    super(`column ${column}: expected ${expected}, found ${foundOf(found)}`)
    this.name = 'RowShapeError'
  }
}

function foundOf(value: unknown): string {
  if (value === undefined) return 'missing column'
  if (value === null) return 'NULL'
  return `${typeof value} ${String(value)}`
}

function textIn(value: SqlValue | undefined, column: string): string {
  if (typeof value === 'string') return value
  throw new RowShapeError(column, 'text', value)
}

function integerIn(value: SqlValue | undefined, column: string): number {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value
  if (typeof value === 'bigint') {
    const converted = Number(value)
    if (Number.isSafeInteger(converted)) return converted
  }
  throw new RowShapeError(column, 'integer', value)
}

export function readText(row: Row, column: string): string {
  return textIn(row[column], column)
}

export function readNullableText(row: Row, column: string): string | null {
  const value = row[column]
  return value === null ? null : textIn(value, column)
}

export function readInteger(row: Row, column: string): number {
  return integerIn(row[column], column)
}

export function readNullableInteger(row: Row, column: string): number | null {
  const value = row[column]
  return value === null ? null : integerIn(value, column)
}
