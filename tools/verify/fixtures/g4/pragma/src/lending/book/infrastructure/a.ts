export const x = (db: { sql(...a: unknown[]): unknown }) => db.sql`PRAGMA table_info(books)`
