import { existsSync } from 'node:fs'
import path from 'node:path'
import { droppedLine, readWithout } from './engine/report.ts'
import { checkRepositoryContainers } from './engine/containers.ts'
import { configuredDotnet } from './configured-dotnet.ts'
import { configuredNode } from './configured-node.ts'
import { configuredRules } from './engine/rule-register.ts'
import type { loadRepositoryConfig } from './repository-config.ts'

/** Production command composition for a validated repository. Both reports use the same policy. */
export function configuredVerification(policy: ReturnType<typeof loadRepositoryConfig>) {
  const { library, build, parity, notes } = policy
  const node = configuredNode(library)
  const dotnet = configuredDotnet(library, build, parity)
  const rules = configuredRules(notes)
  const usage = 'usage: node ' + library.roots.verifier + '/all.ts [--without worker]'
  function command(repo: string, args: string[], today: string, print: (line: string) => void): number {
    const without = readWithout(args, usage)
    const contracts = path.join(repo, library.roots.contracts)
    const result = node.runAll(path.join(repo, library.roots.nodeSource), contracts, node.repositoryStandards(repo, today), without)
    for (const line of result.lines) print(line)
    // The Node stage has already validated (or reported) the catalog. An absent .NET tree adds no lines.
    const managed = existsSync(path.join(repo, library.roots.dotnet, library.roots.dotnetSource))
      ? dotnet.runDotnet(repo, contracts, without)
      : { lines: [], dropped: 0, exitCode: 0 }
    for (const line of managed.lines) print(line)
    // A detached fixture with no app tree still supports the partial-source report.
    const inventory = existsSync(path.join(repo, '.git')) || existsSync(path.join(repo, library.roots.apps))
      ? checkRepositoryContainers(repo, library) : []
    for (const finding of inventory) print(finding)
    if (without !== null) print(droppedLine(without, result.dropped + managed.dropped))
    return Math.max(result.exitCode, managed.exitCode, inventory.length ? 1 : 0)
  }
  return { node, dotnet, command, rules }
}
