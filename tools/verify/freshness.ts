// Issue #199: review dates cover hand-maintained claims that the other docs checks cannot verify.
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { checkDiagrams } from './diagrams.ts'
import { docsPages, entryAt, runDocsCheck } from './docs-check.ts'
import { isDate, REVIEW_KEYS } from './review-dates.ts'

function reviewFields(text: string): Map<string, string> {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  const end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === '---')
  const fields = new Map<string, string>()
  if (lines[0]?.trimEnd() !== '---' || end < 0) return fields
  for (const line of lines.slice(1, end)) {
    const [, key, value = ''] = /^([a-z_]+):(?:[ \t]+(.*))?$/.exec(line) ?? []
    if (key && REVIEW_KEYS.includes(key)) {
      const scalar = value.replace(/(?:^|[ \t]+)#.*$/, '').trim()
      fields.set(key, scalar.replace(/^(['"])(.*)\1$/, '$2').trim())
    }
  }
  return fields
}

export function checkFreshness(repo: string, today = new Date().toISOString().slice(0, 10)) {
  const problems: string[] = []
  const overdue: { file: string; reviewBy: string }[] = []
  const pages = docsPages(repo)
  if (entryAt(path.join(repo, 'AGENTS.md'))?.isFile()) pages.unshift('AGENTS.md')

  for (const file of pages) {
    const fields = reviewFields(readFileSync(path.join(repo, file), 'utf8'))
    if (fields.size === 0) continue
    const missing = REVIEW_KEYS.filter(key => !fields.get(key))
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
    json: repo => {
      const today = new Date().toISOString().slice(0, 10)
      const pages = checkFreshness(repo, today)
      const diagrams = checkDiagrams(repo, today)
      return { problems: [...pages.problems, ...diagrams.problems], overdue: [...pages.overdue, ...diagrams.overdue] }
    },
    check: repo => {
      const { problems, overdue } = checkFreshness(repo)
      const findings = overdue.map(({ file, reviewBy }) =>
        `${file}: overdue since ${reviewBy} (report only, see the weekly issue)`)
      return { problems, reportOnly: { findings, summary: 'overdue page(s)' } }
    },
  })
}
