import type { DatabaseSync } from 'node:sqlite'
export const x = 1
export const find = (db: { sql(...a: unknown[]): unknown }) =>
  db.sql`SELECT version FROM books WHERE id = ${1}`
