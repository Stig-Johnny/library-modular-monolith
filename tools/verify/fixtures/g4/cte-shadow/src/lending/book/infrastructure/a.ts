export const x = (db: { sql(...a: unknown[]): unknown }) => db.sql`WITH books AS (SELECT 1) DELETE FROM books`
