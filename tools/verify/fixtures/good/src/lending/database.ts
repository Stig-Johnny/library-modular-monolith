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
// J06 ruling: the one shape in which the factory prepares text the runtime capability checked.
export const prepareChecked = (d: { prepare(s: string): unknown }) =>
  (checkedSql: string) => d.prepare(checkedSql)
// J06 ruling: transaction controls are exactly these three literals, run with .exec.
export const controls = (d: { exec(s: string): void }) => ({
  begin: () => d.exec('BEGIN IMMEDIATE'),
  commit: () => d.exec('COMMIT'),
  rollback: () => d.exec('ROLLBACK'),
})
