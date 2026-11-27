export const x = (db: { sql(...a: unknown[]): unknown }) => db.sql`ATTACH 'x.db' AS x`
