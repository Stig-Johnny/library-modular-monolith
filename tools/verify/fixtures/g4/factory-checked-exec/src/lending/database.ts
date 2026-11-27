export const f = (d: { exec(s: string): void }) => (checkedSql: string) => d.exec(checkedSql)
