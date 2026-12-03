import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { extractContracts, requireContract } from '../contracts.ts'
import type { LibraryConfig } from './config.ts'
import { requireRegularConfigFile } from './config-data.ts'

/** The committed inventory ignores untracked ports and build output, also in a dirty worker checkout. */
function trackedFiles(repo: string, apps: string): Set<string> {
  const git = spawnSync('/usr/bin/git', ['-c', 'safe.directory=' + path.resolve(repo), '-c', 'core.hooksPath=/dev/null',
    '-c', 'core.fsmonitor=false', '--no-replace-objects', '--git-dir=.git',
    'ls-tree', '-r', '-z', '--name-only', 'HEAD', '--', apps + '/'], {
    cwd: repo, encoding: 'utf8', env: { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_ALLOW_PROTOCOL: '', GIT_OPTIONAL_LOCKS: '0' },
  })
  if (git.error || git.status !== 0) throw new Error('cannot read the committed app inventory from Git')
  return new Set(git.stdout.split('\0').filter(Boolean))
}

export function checkRepositoryContainers(repo: string, config: LibraryConfig): string[] {
  const { roots, modules: { composition } } = config
  const file = roots.contracts + '/README.md'
  const rule = 'G1-container'
  const issues: string[] = []
  function issue(line: number, message: string): void { issues.push(rule + ' ' + file + ':' + line + ': ' + message) }
  try {
    requireRegularConfigFile(repo, file)
    const charts = extractContracts(readFileSync(path.join(repo, file), 'utf8'), file)
    const chart = requireContract(charts, 'flowchart', 'containers')
    if (chart.kind !== 'flowchart' || !chart.applications) throw new Error('missing container diagram')
    const tracked = trackedFiles(repo, roots.apps)
    const prefix = roots.apps + '/'
    const shipped = new Set<string>()
    for (const name of tracked) {
      const rest = name.slice(prefix.length)
      const slash = rest.indexOf('/')
      if (slash > 0) shipped.add(rest.slice(0, slash))
    }
    const entries = [roots.nodeSource + '/' + composition.nodeEntry,
      [roots.dotnet, roots.dotnetSource, composition.dotnetProject, composition.dotnetEntry].join('/')]
    const configured = new Map<string, string>()
    for (const entry of entries) {
      const app = entry.slice(prefix.length).split('/')[0] ?? ''
      if (!entry.startsWith(prefix) || !shipped.has(app)) issue(chart.line, 'configured entry is outside the shipped apps: ' + entry)
      else if (configured.has(app)) issue(chart.line, 'two configured entry points for ' + app)
      else configured.set(app, entry)
    }
    const boxes = new Set<string>()
    const databases = new Set(chart.databaseNodes.map(node => node.id))
    for (const { id, entry, line } of chart.applications) {
      if (boxes.has(id) || databases.has(id)) issue(line, 'duplicate container ' + id)
      boxes.add(id)
      const dir = prefix + id + '/'
      if (!shipped.has(id)) issue(line, 'diagram shows ' + id + ' but no app ships in ' + dir)
      else if (!entry.startsWith(dir) || !tracked.has(entry)) issue(line, 'entry must be a committed file in ' + dir + ': ' + entry)
      else {
        try { requireRegularConfigFile(repo, entry) } catch { issue(line, 'entry-point file is missing or is not a regular file: ' + entry) }
        const expected = configured.get(id)
        if (expected && entry !== expected) issue(line, 'entry for ' + id + ' must be ' + expected + ', found ' + entry)
      }
    }
    for (const app of shipped) {
      if (!configured.has(app)) issue(chart.line, 'configure an entry point for shipped app ' + prefix + app)
      if (!boxes.has(app)) issue(chart.line, 'shipped app missing from diagram: ' + prefix + app)
    }
    for (const edge of chart.edges) {
      if (!boxes.has(edge.from) || !databases.has(edge.to)) issue(edge.line, 'expected a connection from a declared app to a database: ' + edge.from + ' --> ' + edge.to)
    }
  } catch (error) { issue(1, error instanceof Error ? error.message : String(error)) }
  return issues
}
