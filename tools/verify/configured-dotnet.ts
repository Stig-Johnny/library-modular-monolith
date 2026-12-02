import { existsSync } from 'node:fs'
import path from 'node:path'
import { dotnetReport, type Without } from './all.ts'
import { loadContracts } from './contracts.ts'
import { configuredDotnetExtractor } from './dotnet-extract.ts'
import { configuredDotnetTests } from './dotnet-tests.ts'
import { validateConfigContracts, type LibraryConfig } from './engine/config.ts'
import { configuredBuild } from './engine/dotnet-build.ts'
import type { validateBuildPolicy } from './engine/policy-data.ts'

export function configuredDotnet(library: LibraryConfig, build: ReturnType<typeof validateBuildPolicy>) {
  const extractor = configuredDotnetExtractor(library, build.placement)
  const checkTests = configuredDotnetTests(library, build, extractor.outsideNamespaces)
  const { dotnet, dotnetSource, dotnetTests } = library.roots
  function runDotnet(repo: string, contracts: string, without: Without = null) {
    if (existsSync(contracts) || existsSync(path.join(repo, dotnet, dotnetSource))) {
      validateConfigContracts(library, loadContracts(contracts))
    }
    return dotnetReport(repo, contracts, without, dotnet + '/' + dotnetSource, dotnet + '/' + dotnetTests, (src, docs) => {
      const result = extractor.extractDiagrams(src, docs)
      return { violations: result.violations, summary: extractor.summaryDiagrams(result) }
    }, checkTests)
  }
  return { ...extractor, ...configuredBuild(library, build), checkDotnetTests: checkTests, runDotnet }
}
