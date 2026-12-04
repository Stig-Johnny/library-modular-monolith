import assert from 'node:assert/strict'
import path from 'node:path'

import { checkDecisions } from './decisions.ts'
import { checkDiagrams } from './diagrams.ts'
import { checkFreshness } from './freshness.ts'
import { checkFrontmatter } from './frontmatter.ts'
import { checkGeneratedBlocks } from './generated-blocks.ts'
import { checkLinks } from './links.ts'

const fixtures = path.join(import.meta.dirname, 'fixtures')
const cases = [
  ['frontmatter', checkFrontmatter(fixtures), 'docs/no-status.md: missing key(s): status'],
  ['links', checkLinks(fixtures), 'missing.md: missing file'],
  ['decisions', checkDecisions(fixtures), 'D1 references missing decision 9999'],
  ['generated-blocks', checkGeneratedBlocks(fixtures), 'unknown generator "unregistered"'],
  ['freshness', checkFreshness(fixtures).problems, 'docs/review.md: missing key(s): review_by'],
  ['diagrams', checkDiagrams(fixtures).problems, 'missing contract or illustrative marker'],
] as const

for (const [name, findings, expected] of cases) {
  assert.equal(findings.length, 1, `${name}: ${findings.join('\n')}`)
  const [finding] = findings
  assert.ok(finding?.includes(expected), `${name}: ${finding}`)
  console.log(`${name}: ${finding}`)
}
console.log(`${cases.length} broken docs fixtures detected.`)
