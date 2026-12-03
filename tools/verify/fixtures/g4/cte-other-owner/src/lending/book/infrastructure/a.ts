export const x = (db: { sql(...a: unknown[]): unknown }) => db.sql`WITH sample AS (SELECT id FROM patrons) SELECT id FROM sample`
