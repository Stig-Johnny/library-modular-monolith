// G5: a recorded flow against its diagram. Each app's recorder writes one log per flow in one
// neutral format (D21), and the shared comparison holds every language to
// the same rules (docs/verification/README.md, "G5: how a flow is compared"; D10, D12, D45).
//
//   node tools/verify/flows.ts --logs <dir> --app node=full --app dotnet=from-use-case
//
// reads <dir>/<app>/<flow-name>.jsonl for each app named, after all of that app's tests have run.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { group } from './checked.ts'
import { loadReviewedLibraryConfig } from './repository-build-target.ts'
import { configuredFlows, type FlowMode, type LogEntry } from './engine/flows.ts'

export { FlowLogError, loadFlows, readFlowLog } from './engine/flows.ts'
export type { DesignedFlow, FlowDifference, FlowMode, FlowRecord, LogEntry } from './engine/flows.ts'

type RepositoryFlows = ReturnType<typeof configuredFlows>

// Bound together on import from the same authenticated policy used by the standalone command.
export let WEB_PARTICIPANTS: ReadonlySet<string>
export let compareFlow: RepositoryFlows['compareFlow']
export let checkAppFlows: RepositoryFlows['checkAppFlows']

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

function checkRecordings(repo: string, flows: RepositoryFlows, options: FlowOptions): number {
  const designed = flows.loadRepositoryFlows(repo)
  let failed = false
  for (const { app, mode } of options.apps) {
    const dir = path.resolve(options.logs, app)
    const entries = readLogEntries(dir)
    const result = flows.checkAppFlows(designed, app, mode, dir, entries)
    for (const line of result.lines) console.log(line)
    if (result.failed) failed = true
  }
  return failed ? 1 : 0
}

try {
  // Usage errors precede configuration errors, which in turn precede diagram or log errors.
  const options = import.meta.main ? parseFlowArgs(process.argv.slice(2)) : null
  const repo = path.resolve(import.meta.dirname, '../..')
  const config = loadReviewedLibraryConfig(repo)
  const flows = configuredFlows(config)
  WEB_PARTICIPANTS = new Set(config.flows.webParticipants)
  compareFlow = flows.compareFlow
  checkAppFlows = flows.checkAppFlows
  if (options !== null) process.exitCode = checkRecordings(repo, flows, options)
} catch (error) {
  if (!import.meta.main) throw error
  console.log(`flows: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
