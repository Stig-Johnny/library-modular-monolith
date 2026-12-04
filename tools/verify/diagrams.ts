// Issue #200: every diagram needs a code gate or a recorded human review.
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { ContractError, extractContracts } from './contracts.ts'
import { docsPages, runDocsCheck, scanMarkdown } from './docs-check.ts'
import { isDate, REVIEW_KEYS } from './review-dates.ts'

const TYPES = new Set(`
  architecture-beta block block-beta C4Context C4Container C4Component C4Dynamic C4Deployment
  classDiagram classDiagram-v2 erDiagram flowchart flowchart-elk gantt gitGraph graph info
  journey kanban mindmap packet packet-beta pie quadrantChart radar-beta requirementDiagram
  sankey sankey-beta sequenceDiagram stateDiagram stateDiagram-v2 timeline treemap treemap-beta
  xychart xychart-beta zenuml
`.trim().split(/\s+/))
const CONTRACT = /^%%\s*contract\b/i
const ILLUSTRATIVE = /^%%\s*illustrative\b/i
const FIELDS = new RegExp(`^%% illustrative: ${REVIEW_KEYS.map(key => `${key}=([^;\\s]+)`).join('; ')}$`)
const MAX_REVIEW_PERIOD = 90 * 24 * 60 * 60 * 1000

function reviewProblem(owner: string, checkedOn: string, reviewBy: string): string | undefined {
  if (owner !== 'lead' && owner !== 'owner') return 'owner must be lead or owner'
  if (!isDate(checkedOn)) return 'checked_on must be a valid YYYY-MM-DD date'
  if (!isDate(reviewBy)) return 'review_by must be a valid YYYY-MM-DD date'
  if (reviewBy < checkedOn) return 'review_by is before checked_on'
  if (Date.parse(reviewBy) - Date.parse(checkedOn) > MAX_REVIEW_PERIOD) {
    return 'review_by must be within 90 days of checked_on'
  }
  return undefined
}

export function checkDiagrams(repo: string, today = new Date().toISOString().slice(0, 10)) {
  const problems: string[] = []
  const overdue: { file: string; line: number; reviewBy: string }[] = []
  for (const file of docsPages(repo, true)) {
    const { lines, fences } = scanMarkdown(readFileSync(path.join(repo, file), 'utf8'))
    const report = (line: number, message: string) => problems.push(`${file}:${line}: ${message}`)
    for (const fence of fences) {
      // Mermaid is the only diagram language used in the covered pages.
      if (fence.info.split(/\s/, 1)[0] !== 'mermaid') continue
      const { start, end, closed, body } = fence
      if (!closed) report(start + 1, 'unclosed Mermaid fence')
      const content = body.map(line => line.trim())
      const header = content.findIndex(line => line && !line.startsWith('%%'))
      const type = content[header]?.split(/[\s;]/, 1)[0] ?? ''
      if (!TYPES.has(type)) {
        report(header < 0 ? start + 1 : start + 2 + header, 'expected a known Mermaid diagram type')
      }

      const hasContract = content.some(line => CONTRACT.test(line))
      let hasIllustrative = false
      for (const [index, marker] of content.entries()) {
        if (!ILLUSTRATIVE.test(marker)) continue
        const line = start + 2 + index
        if (hasIllustrative) {
          report(line, 'duplicate illustrative marker')
          continue
        }
        hasIllustrative = true
        if (hasContract) report(line, 'diagram has both contract and illustrative markers')
        const [, owner, checkedOn, reviewBy] = FIELDS.exec(marker) ?? []
        if (!owner || !checkedOn || !reviewBy) {
          report(line, 'expected %% illustrative: owner=<role>; checked_on=YYYY-MM-DD; review_by=YYYY-MM-DD')
          continue
        }
        const problem = reviewProblem(owner, checkedOn, reviewBy)
        if (problem) report(line, problem)
        else if (reviewBy < today) overdue.push({ file, line, reviewBy })
      }
      if (!hasContract && !hasIllustrative) report(start + 1, 'missing contract or illustrative marker')
      if (!hasContract || !closed) continue
      try {
        if (!file.startsWith('docs/architecture/') || extractContracts(lines.slice(start, end).join('\n'), file).length !== 1) {
          report(start + 1, 'contract is outside the gated tree or is not recognized by the contract reader')
        }
      } catch (error) {
        if (!(error instanceof ContractError)) throw error
        report(start + error.line, error.message.slice(`${file}:${error.line}: `.length))
      }
    }
  }
  return { problems, overdue }
}

if (import.meta.main) {
  runDocsCheck({
    file: 'diagrams.ts', label: 'DIAGRAMS', rule: 'DOCS-diagrams', summary: 'problem(s)',
    check: repo => {
      const { problems, overdue } = checkDiagrams(repo)
      const findings = overdue.map(({ file, line, reviewBy }) => `${file}:${line}: overdue since ${reviewBy}`)
      return { problems, reportOnly: { findings, summary: 'overdue' } }
    },
  })
}
