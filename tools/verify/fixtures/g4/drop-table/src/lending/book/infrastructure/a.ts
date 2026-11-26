export const x = (db: { sql(...a: unknown[]): unknown }) => db.sql`DROP TABLE books`
