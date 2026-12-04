// Issue #199: review dates cover hand-maintained claims that the other docs checks cannot verify.
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { docsPages, entryAt, runDocsCheck } from './docs-check.ts'

const KEYS = ['owner', 'checked_on', 'review_by']

function reviewFields(text: string): Map<string, string> {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  const end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === '---')
  const fields = new Map<string, string>()
  if (lines[0]?.trimEnd() !== '---' || end < 0) return fields
  for (const line of lines.slice(1, end)) {
    const [, key, value = ''] = /^([a-z_]+):(?:[ \t]+(.*))?$/.exec(line) ?? []
    if (key && KEYS.includes(key)) {
      const scalar = value.replace(/(?:^|[ \t]+)#.*$/, '').trim()
      fields.set(key, scalar.replace(/^(['"])(.*)\1$/, '$2').trim())
    }
  }
  return fields
}

function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return false
  const date = new Date(value)
  // Date can normalize an impossible day into the next month.
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function checkFreshness(repo: string, today = new Date().toISOString().slice(0, 10)) {
  const problems: string[] = []
  const overdue: { file: string; reviewBy: string }[] = []
  const pages = docsPages(repo)
  if (entryAt(path.join(repo, 'AGENTS.md'))?.isFile()) pages.unshift('AGENTS.md')

  for (const file of pages) {
    const fields = reviewFields(readFileSync(path.join(repo, file), 'utf8'))
    if (fields.size === 0) continue
    const missing = KEYS.filter(key => !fields.get(key))
    if (missing.length) problems.push(`${file}: missing key(s): ${missing.join(', ')}`)

    const checkedOn = fields.get('checked_on') ?? ''
    const reviewBy = fields.get('review_by') ?? ''
    const validCheckedOn = isDate(checkedOn)
    if (checkedOn && !validCheckedOn) problems.push(`${file}: checked_on must be a valid YYYY-MM-DD date`)
    if (!isDate(reviewBy)) {
      if (reviewBy) problems.push(`${file}: review_by must be a valid YYYY-MM-DD date`)
      continue
    }
    if (validCheckedOn && reviewBy < checkedOn) {
      problems.push(`${file}: review_by is before checked_on`)
    }
    if (reviewBy < today) {
      overdue.push({ file, reviewBy })
    }
  }
  return { problems, overdue }
}

if (import.meta.main) {
  runDocsCheck({
    file: 'freshness.ts', label: 'FRESHNESS', rule: 'DOCS-freshness', summary: 'problem(s)',
    json: checkFreshness,
    check: repo => {
      const { problems, overdue } = checkFreshness(repo)
      const findings = overdue.map(({ file, reviewBy }) =>
        `${file}: overdue since ${reviewBy} (report only, see the weekly issue)`)
      return { problems, reportOnly: { findings, summary: 'overdue page(s)' } }
    },
  })
}
