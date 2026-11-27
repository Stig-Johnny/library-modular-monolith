export const ensure = (db: { sql(...a: unknown[]): unknown }) => db.sql`CREATE TABLE IF NOT EXISTS catalogue_book (id TEXT)`
