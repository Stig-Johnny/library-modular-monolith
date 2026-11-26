export const x = (db: { sql(...a: unknown[]): unknown }) => db.sql`SELECT 1; DELETE FROM books`
