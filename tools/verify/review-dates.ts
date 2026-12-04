export const REVIEW_KEYS = ['owner', 'checked_on', 'review_by']

export function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return false
  const date = new Date(value)
  // Date can normalize an impossible day into the next month.
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}
