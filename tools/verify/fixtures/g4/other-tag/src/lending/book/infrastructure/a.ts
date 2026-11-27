export const all = (db: { all(...a: unknown[]): unknown }) => db.all`SELECT * FROM patrons`
