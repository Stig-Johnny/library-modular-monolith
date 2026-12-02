import { existsSync } from 'node:fs'
import path from 'node:path'
import { dotnetReport, type Without } from './engine/report.ts'
import { loadContracts } from './contracts.ts'
import { configuredDotnetExtractor } from './engine/dotnet-extraction.ts'
import { configuredDotnetTests } from './engine/dotnet-test-files.ts'
import { validateConfigContracts, type LibraryConfig } from './engine/config.ts'
import { configuredBuild } from './engine/dotnet-build.ts'
import { configuredParity } from './engine/parity.ts'
import { configuredKind } from './engine/rule-register.ts'
import type { validateBuildPolicy, validateParityPolicy } from './engine/policy-data.ts'

export function configuredDotnet(library: LibraryConfig, build: ReturnType<typeof validateBuildPolicy>,
  exceptions: ReturnType<typeof validateParityPolicy>) {
  const checkParity = configuredParity(library, exceptions)
  const classify = configuredKind(library.roots.verifier)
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
    }, checkTests, checkParity, classify)
  }
  return { ...extractor, checkParity, ...configuredBuild(library, build), checkDotnetTests: checkTests, runDotnet }
}
