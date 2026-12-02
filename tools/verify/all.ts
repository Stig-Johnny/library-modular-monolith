import { existsSync } from 'node:fs'
import path from 'node:path'
import { readWithout, type StandardsOptions, type Without } from './engine/report.ts'
import { configuredVerification } from './configured-verification.ts'
import { repositoryPolicy } from './repository-config.ts'

export { droppedLine, readWithout, nodeReport, dotnetReport, type RunResult, type StandardsOptions, type Without } from './engine/report.ts'

export function parseWithout(args: string[]): Without {
  return readWithout(args, 'usage: node tools/verify/all.ts [--without worker]')
}

function production() {
  return configuredVerification(repositoryPolicy())
}

export function repositoryStandards(repo: string, today: string): StandardsOptions {
  return production().node.repositoryStandards(repo, today)
}

export function runAll(src: string, contracts: string, standards: StandardsOptions | null = null, without: Without = null) {
  return production().node.runAll(src, contracts, standards, without)
}

export function runDotnet(repo: string, contracts: string, without: Without = null) {
  const policy = repositoryPolicy()
  if (!existsSync(path.join(repo, policy.library.roots.dotnet, policy.library.roots.dotnetSource))) {
    return { lines: [], exitCode: 0, dropped: 0 }
  }
  return configuredVerification(policy).dotnet.runDotnet(repo, contracts, without)
}

if (import.meta.main) {
  const repo = path.resolve(import.meta.dirname, '../..')
  const args = process.argv.slice(2)
  parseWithout(args)
  const verifier = production()
  process.exitCode = verifier.command(repo, args, new Date().toISOString().slice(0, 10), line => console.log(line))
}
