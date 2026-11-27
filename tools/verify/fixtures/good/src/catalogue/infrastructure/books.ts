export const add = (db: { sql(...a: unknown[]): unknown }) =>
  db.sql`INSERT INTO catalogue_book_instance (id) VALUES (${1})`
