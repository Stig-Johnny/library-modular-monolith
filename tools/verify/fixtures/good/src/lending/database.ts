import { DatabaseSync } from 'node:sqlite'
export const x = 1
export const ensure = (
  d: { exec(s: string): void },
  db: { sql(...a: unknown[]): unknown },
) => {
  d.exec('CREATE TABLE IF NOT EXISTS lending_outbox (id TEXT)')
  db.sql`CREATE TABLE IF NOT EXISTS lending_outbox (id TEXT)`
  db.sql`CREATE TABLE IF NOT EXISTS books (id TEXT, version INTEGER)`
  db.sql`INSERT INTO books (id, version) VALUES (${'b'}, 0) ON CONFLICT (id) DO UPDATE SET version = version + 1`
}
