import { DatabaseSync } from 'node:sqlite'
export const x = 1
export const ensure = (
  d: { exec(s: string): void },
  db: { sql(...a: unknown[]): unknown },
) => {
  d.exec('CREATE TABLE IF NOT EXISTS lending_outbox (id TEXT)')
  db.sql`CREATE TABLE IF NOT EXISTS lending_outbox (id TEXT)`
}
