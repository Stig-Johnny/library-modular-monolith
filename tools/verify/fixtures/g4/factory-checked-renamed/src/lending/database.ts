export const f = (d: { prepare(s: string): unknown }) => (text: string) => d.prepare(text)
