import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { configuredEvents } from './engine/node-events.ts'
import { configuredDotnetExtractor } from './engine/dotnet-extraction.ts'
import { loadRepositoryConfig } from './repository-config.ts'

test('the production buses and every configured publisher grant stay visible to their source gates', () => {
  const repo = path.resolve(import.meta.dirname, '../..')
  const { library, build } = loadRepositoryConfig(repo)
  const { publishers, roots } = library
  const contracts = path.join(repo, roots.contracts)
  function findings() {
    return [
      configuredEvents(library).checkEvents(path.join(repo, roots.nodeSource), contracts),
      configuredDotnetExtractor(library, build.placement).extractDiagrams(path.join(repo, roots.dotnet, roots.dotnetSource), contracts).violations,
    ].flat().filter(row => row.rule.endsWith('-publisher-owner')).map(row => [row.file, row.message]).sort()
  }

  // Withhold all grants: each real request must now report its file and both owner names.
  const sites = publishers.sites
  publishers.sites = []
  const expected = sites.flatMap(site => [site.nodeFile, site.dotnetFile].map(file =>
    [file, 'requested publisher ' + site.module + '/' + site.component + '; this file has no publisher grant']))
  assert.deepEqual(findings(), expected.sort())

  // A stale member name must fail at the configured bus even if no requests match it.
  publishers.nodeMember += 'Renamed'
  publishers.dotnetMember += 'Renamed'
  const missing = 'publisher factory declaration missing: '
  assert.deepEqual(findings(), [[publishers.nodeBus, missing + publishers.nodeMember],
    [publishers.dotnetBus, missing + publishers.dotnetMember]].sort())
})
