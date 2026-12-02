import path from 'node:path'
import { droppedLine, readWithout } from './all.ts'
import { configuredDotnet } from './configured-dotnet.ts'
import { configuredNode } from './configured-node.ts'
import { configuredRules } from './engine/rule-register.ts'
import type { loadRepositoryConfig } from './repository-config.ts'

/** Side-by-side command composition for a validated repository. Both reports use the same policy. */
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
    const managed = dotnet.runDotnet(repo, contracts, without)
    for (const line of managed.lines) print(line)
    if (without !== null) print(droppedLine(without, result.dropped + managed.dropped))
    return Math.max(result.exitCode, managed.exitCode)
  }
  return { command, rules }
}
