import path from 'node:path'

import { listOf, readConfigFile, record, spelling } from './engine/config-data.ts'
import { loadFlows } from './engine/flows.ts'
import { validateRuleNotes } from './engine/policy-data.ts'
import { configuredKind, configuredRules, ruleIds } from './engine/rule-register.ts'

export const projectSourceLink = /^https?:\/\/github\.com\/[^/]+\/library-modular-monolith\//i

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

export const generators = new Map<string, (repo: string) => string>([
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
