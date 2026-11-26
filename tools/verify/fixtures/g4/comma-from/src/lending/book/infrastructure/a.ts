export const x = (db: { sql(...a: unknown[]): unknown }) => db.sql`SELECT * FROM books b, patron_holds h`
