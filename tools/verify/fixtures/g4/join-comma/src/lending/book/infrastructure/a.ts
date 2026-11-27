export const x = (db: { sql(...a: unknown[]): unknown }) => db.sql`SELECT * FROM books JOIN books b2 ON 1, patrons`
