export const all = (db: { all<T>(...a: unknown[]): T }) => db.all<{ id: string }>`SELECT * FROM patrons`
