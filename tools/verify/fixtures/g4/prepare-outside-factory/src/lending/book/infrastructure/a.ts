export const x = (db: { prepare(s: string): void }) => db.prepare('SELECT 1')
