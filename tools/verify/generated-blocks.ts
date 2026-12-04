// Issue #198: compare live Markdown facts with their inputs and keep source locations out of prose.
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { docsPages, markdownBody, maskCodeSpans, runDocsCheck } from './docs-check.ts'
import { listOf, readConfigFile, record, spelling } from './engine/config-data.ts'
import { loadFlows } from './engine/flows.ts'
import { validateRuleNotes } from './engine/policy-data.ts'
import { configuredKind, configuredRules, ruleIds } from './engine/rule-register.ts'

const BLOCK_RULE = 'DOCS-generated'
const PROSE_RULE = 'DOCS-line-numbers'
const MARKER = /^ {0,3}<!-- (\/?)generated:([^\s<>]+) -->[ \t]*$/
const EXCEPTION = /^<!-- allow-line-number: [^\s].*? -->$/
const COMMENT = /<!--[\s\S]*?(?:-->|$)/g
const LOCATION = /(?:(?<![\w./\\-])[\w./\\-]+\.[a-z][\w-]*(?::|#L)\d+|\b(?:lines?|l\.)[ \t]+\d+)(?:[ \t]*[-\u2013][ \t]*L?\d+)?\b/gi

const readDomainPolicy = record({
  minimumCoverage: (value, label) => {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 100) {
      throw new Error(label + ': expected a percentage')
    }
    return value
  },
  mutations: listOf(record({
    scenario: spelling(/^S\d+(?:\/F\d+)?:$/),
    label: spelling(/^[a-z-]+$/),
    before: spelling(/.+/),
    after: spelling(/.+/),
  })),
})

const generators = new Map<string, (repo: string) => string>([
  ['rule-kinds', () => {
    const design = ruleIds.map(configuredKind('tools/verify')).filter(kind => kind === 'design').length
    return `**Rule kinds (D52):** ${design} design and ${ruleIds.length - design} worker rules.`
  }],
  ['docs-rules', repo => {
    const notes = validateRuleNotes(readConfigFile(repo, 'tools/verify/config/rule-notes.json'), ruleIds)
    const rows = configuredRules(notes).filter(rule => rule.gate === 'DOCS').map(({ id, summary, kind }) =>
      `| ${summary} | DOCS | ${kind} | \`${id}\` |`)
    return ['| Rule | Gate | Kind | Rule ids |', '|---|---|---|---|', ...rows].join('\n')
  }],
  ['architecture-flows', repo => {
    const flows = loadFlows(path.join(repo, 'docs/architecture'))
    const pilot = flows.filter(flow => flow.pilot).length
    return `[Flows](flows/) (G5) has ${flows.length} sequence diagrams. The pilot covers ${pilot} of them.`
  }],
  ['domain-policy', repo => {
    const file = 'scripts/ci/domain-policy.json'
    const { minimumCoverage, mutations } = readDomainPolicy(readConfigFile(repo, file), file)
    const scenarios = mutations.map(({ scenario, label }) => `${label} (${scenario.split(/[:/]/)[0]})`)
    return `Each Node domain file needs ${minimumCoverage}% line coverage. The ${scenarios.length} patron policy checks cover ${scenarios.join(', ')}.`
  }],
])

function blankComment(comment: string): string {
  return comment.replace(/[^\n]/g, ' ')
}

function proseProblems(lines: string[], report: (line: number, message: string) => void): void {
  const visible = maskCodeSpans(lines.join('\n')).replace(COMMENT, comment =>
    EXCEPTION.test(comment) ? ' <!-- allow-line-number --> ' : blankComment(comment))
  for (const [index, line] of visible.split('\n').entries()) {
    if (line.includes('<!-- allow-line-number -->')) continue
    // External source links may point at a pinned upstream revision.
    const local = line.replace(/https?:\/\/[^\s<>()]+/g, url =>
      /^https?:\/\/github\.com\/[^/]+\/library-modular-monolith\//i.test(url) ? url : '')
    for (const [location] of local.matchAll(LOCATION)) {
      report(index, `line number reference "${location}"; use a symbol or heading`)
    }
  }
}

export function checkGeneratedBlocks(repo: string, write = false): string[] {
  const problems: string[] = []
  const cache = new Map<string, string>()
  let edited = false
  for (const page of docsPages(repo)) {
    const file = path.join(repo, page)
    const text = readFileSync(file, 'utf8')
    const lines = text.split('\n')
    const prose = markdownBody(text)
    const markers = maskCodeSpans(prose.join('\n')).replace(COMMENT, comment =>
      MARKER.test(comment) ? comment : blankComment(comment)).split('\n')
    const findings: { index: number; rule: string; message: string }[] = []
    const blockProblem = (index: number, message: string) => findings.push({ index, rule: BLOCK_RULE, message })
    const edits: { start: number; end: number; content: string[] }[] = []
    let open: { index: number; name: string } | undefined

    for (const [index, line] of markers.entries()) {
      if (line !== prose[index]) continue
      const [, closing, name] = MARKER.exec(line) ?? []
      if (!name) continue
      prose[index] = ''
      if (!closing) {
        if (open) blockProblem(open.index, `unclosed generated block "${open.name}"`)
        open = { index, name }
        if (!generators.has(name)) blockProblem(index, `unknown generator "${name}"`)
        continue
      }
      if (open?.name !== name) {
        blockProblem(index, `unexpected closing marker for "${name}"`)
        continue
      }
      const start = open.index
      open = undefined
      prose.fill('', start, index)
      const generate = generators.get(name)
      if (!generate) continue
      const expected = cache.get(name) ?? generate(repo)
      cache.set(name, expected)
      const actual = lines.slice(start + 1, index).map(line => line.replace(/\r$/, '')).join('\n')
      if (actual === expected) continue
      if (write) {
        const ending = lines[start]?.endsWith('\r') ? '\r' : ''
        edits.push({ start: start + 1, end: index, content: expected.split('\n').map(line => line + ending) })
      } else {
        blockProblem(start, `stale generated block "${name}"; run with --write`)
      }
    }
    if (open) blockProblem(open.index, `unclosed generated block "${open.name}"`)
    proseProblems(prose, (index, message) => findings.push({ index, rule: PROSE_RULE, message }))

    // Work back from the last block so an edit cannot shift the next range.
    for (const { start, end, content } of edits.reverse()) lines.splice(start, end - start, ...content)
    if (edits.length) {
      writeFileSync(file, lines.join('\n'))
      edited = true
    }
    for (const { index, rule, message } of findings.sort((a, b) => a.index - b.index)) {
      problems.push(`[${rule}] ${page}:${index + 1}: ${message}`)
    }
  }
  // A block can change the line numbers of later findings.
  return edited ? checkGeneratedBlocks(repo) : problems
}

if (import.meta.main) {
  runDocsCheck({
    file: 'generated-blocks.ts', label: 'BLOCKS', summary: 'problem(s)',
    writable: true, check: checkGeneratedBlocks,
  })
}
