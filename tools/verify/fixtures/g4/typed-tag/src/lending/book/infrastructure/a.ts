export const x = (db: { sql(...a: unknown[]): unknown }) => db.sql<{ v: number }>`SELECT v FROM books`
