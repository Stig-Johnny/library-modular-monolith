// A companion to the normal test reporter. Node's percentage threshold is for the whole run.
import { globSync } from 'node:fs'
import path from 'node:path'
import policy from './domain-policy.json' with { type: 'json' }

const minimum = policy.minimumCoverage

export function checkDomainCoverage(expected, files) {
  if (expected.length === 0) throw new Error('G7: no domain source files found')
  const measured = new Map(files.map(file => [file.path, file]))
  const failures = []
  for (const name of expected) {
    const file = measured.get(path.resolve(name))
    if (!(file?.totalLineCount > 0 && 100 * file.coveredLineCount >= minimum * file.totalLineCount)) {
      const covered = file ? file.coveredLineCount + '/' + file.totalLineCount + ' lines' : '0% (never loaded)'
      failures.push(name + ': ' + covered)
    }
  }
  if (failures.length) throw new Error(`G7: domain files below ${minimum}% line coverage:\n` + failures.join('\n'))
}

export default async function* domainCoverage(source) {
  const expected = globSync('apps/node/src/**/domain/**/*.ts').sort()
  let checked = false
  for await (const event of source) {
    if (event.type !== 'test:coverage') continue
    checkDomainCoverage(expected, event.data.summary.files)
    checked = true
    yield `G7: all ${expected.length} domain files reached ${minimum}% line coverage\n`
  }
  if (!checked) throw new Error('G7: Node produced no coverage report')
}
