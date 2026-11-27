export const holds = (db: { sql(...a: unknown[]): unknown }) =>
  db.sql`SELECT p.id FROM patrons p JOIN patron_holds h ON h.patron_id = p.id`
export const recent = (db: { sql(...a: unknown[]): unknown }) =>
  db.sql`WITH recent AS (SELECT id FROM patron_holds) SELECT id FROM recent`
