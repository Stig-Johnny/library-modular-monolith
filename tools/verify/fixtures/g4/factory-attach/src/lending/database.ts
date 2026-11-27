export const f = (d: { exec(s: string): void }) => d.exec('ATTACH \'x\' AS y')
