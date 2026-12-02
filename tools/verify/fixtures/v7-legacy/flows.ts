// G5: a recorded flow against its diagram. Each app's recorder writes one log per flow in one
// neutral format (D21), and the shared comparison holds every language to
// the same rules (docs/verification/README.md, "G5: how a flow is compared"; D10, D12, D45).
//
//   node tools/verify/flows.ts --logs <dir> --app node=full --app dotnet=from-use-case
//
// reads <dir>/<app>/<flow-name>.jsonl for each app named, after all of that app's tests have run.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { group } from '../../checked.ts'
import { configuredFlows, flowChecks, loadFlows, type FlowMode, type LogEntry } from '../../engine/flows.ts'

export { FlowLogError, loadFlows, readFlowLog } from '../../engine/flows.ts'
export type { DesignedFlow, FlowDifference, FlowMode, FlowRecord, LogEntry } from '../../engine/flows.ts'

/**
 * The components with a `web` layer in docs/architecture/layers.md's table ("HTTP adapter
 * (`patronprofile` only)"). Held here rather than parsed from the table's prose; flows.test.ts
 * fails when that row changes, so the two move together.
 */
export const WEB_PARTICIPANTS: ReadonlySet<string> = new Set(['patronprofile'])

export const { compareFlow, checkAppFlows } = flowChecks(name => WEB_PARTICIPANTS.has(name))

const APP_MODE = /^([a-z]+)=(full|from-use-case)$/
const USAGE = 'usage: node tools/verify/flows.ts --logs <dir> --app <app>=full|from-use-case [--app ...]'

export type FlowOptions = { logs: string; apps: Array<{ app: string; mode: FlowMode }> }

/** The command line: --logs once, and --app <app>=<mode> once per app. */
export function parseFlowArgs(args: string[]): FlowOptions {
  let logs: string | null = null
  const apps: FlowOptions['apps'] = []
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index]
    const value = args[index + 1]
    const app = flag === '--app' && value !== undefined ? APP_MODE.exec(value) : null
    if (flag === '--logs' && value !== undefined && logs === null) {
      logs = value
    } else if (app !== null && !apps.some((named) => named.app === group(app, 1))) {
      apps.push({ app: group(app, 1), mode: group(app, 2) === 'full' ? 'full' : 'from-use-case' })
    } else {
      throw new Error(USAGE)
    }
  }
  if (logs === null || apps.length === 0) throw new Error(USAGE)
  return { logs, apps }
}

function readLogEntries(dir: string): LogEntry[] | null {
  if (!existsSync(dir)) return null
  return readdirSync(dir, { withFileTypes: true }).map((entry) => ({
    name: entry.name,
    text: entry.isFile() ? readFileSync(path.join(dir, entry.name), 'utf8') : null,
  }))
}

if (import.meta.main) {
  const repo = path.resolve(import.meta.dirname, '../../../..')
  try {
    const options = parseFlowArgs(process.argv.slice(2))
    // V-7 Step 4: compare the actual post-test logs selected by the runner. Keep the existing
    // policy's output and status, and fail the migration if either policy disagrees.
    const { loadReviewedLibraryConfig } = await import('../../repository-build-target.ts')
    const candidate = configuredFlows(loadReviewedLibraryConfig(repo))
    const designed = loadFlows(path.join(repo, 'docs/architecture'))
    const configuredDiagrams = candidate.loadRepositoryFlows(repo)
    assert.deepEqual(configuredDiagrams, designed, 'configured flow diagrams differ')
    let failed = false
    for (const { app, mode } of options.apps) {
      const dir = path.resolve(options.logs, app)
      const entries = readLogEntries(dir)
      const result = checkAppFlows(designed, app, mode, dir, entries)
      for (const line of result.lines) console.log(line)
      assert.deepEqual(candidate.checkAppFlows(configuredDiagrams, app, mode, dir, entries), result,
        'configured flow results differ for ' + app + '=' + mode)
      failed = failed || result.failed
    }
    process.exitCode = failed ? 1 : 0
  } catch (error) {
    console.log(`flows: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
