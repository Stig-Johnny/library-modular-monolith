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

function readIn<T>(
  row: Row,
  column: string,
  read: (value: SqlValue | undefined, column: string) => T,
  nullable: true,
): T | null
function readIn<T>(
  row: Row,
  column: string,
  read: (value: SqlValue | undefined, column: string) => T,
  nullable: false,
): T
function readIn<T>(
  row: Row,
  column: string,
  read: (value: SqlValue | undefined, column: string) => T,
  nullable: boolean,
): T | null {
  const value = row[column]
  if (value === null && nullable) return null
  return read(value, column)
}

export function readText(row: Row, column: string): string {
  return readIn(row, column, textIn, false)
}

export function readNullableText(row: Row, column: string): string | null {
  return readIn(row, column, textIn, true)
}

export function readInteger(row: Row, column: string): number {
  return readIn(row, column, integerIn, false)
}

export function readNullableInteger(row: Row, column: string): number | null {
  return readIn(row, column, integerIn, true)
}
