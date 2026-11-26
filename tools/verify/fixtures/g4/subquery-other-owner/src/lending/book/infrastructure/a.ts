export const x = (db: { sql(...a: unknown[]): unknown }) =>
  db.sql`SELECT * FROM books WHERE id IN (SELECT book_id FROM dailysheet_holds)`
