export const x = (d: { exec?: (s: string) => void }) => d.exec?.('SELECT 1')
