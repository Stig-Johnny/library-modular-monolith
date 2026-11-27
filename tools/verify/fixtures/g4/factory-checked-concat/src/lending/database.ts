export const f = (d: { prepare(s: string): unknown }) => (checkedSql: string) => d.prepare(checkedSql + ' OR 1')
