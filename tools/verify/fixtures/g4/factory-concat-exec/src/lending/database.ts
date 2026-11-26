export const count = (d: { prepare(s: string): unknown }, table: string) => d.prepare('SELECT count(*) FROM ' + table)
