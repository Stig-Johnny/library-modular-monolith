import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { validateLibraryConfig } from './engine/config.ts'
import { configuredEvents } from './engine/node-events.ts'
import { configuredLayout } from './engine/node-layout.ts'
import { configuredModel } from './engine/node-model.ts'
import { buildImportGraph } from './imports.ts'
import { loadRepositoryConfig } from './repository-config.ts'

const config = loadRepositoryConfig(path.resolve(import.meta.dirname, '../..')).library

test('V-7: each nested domain reports its component arrows in its own chart', () => {
  const nested = config.modules.domains.find(domain => 'components' in domain.layout)
  assert.ok(nested && 'components' in nested.layout)
  const extra = { ...nested, id: 'returns', nodeDirectory: 'returns', dotnetProject: 'Warehouse.Returns',
    layout: { ...nested.layout, contract: 'returns-components', components: [{ id: 'batch', nodeDirectory: 'batch',
      dotnetFolder: 'Batch' }], dotnetComponentOrder: ['batch'] } }
  const extended = validateLibraryConfig({ ...config, modules: { ...config.modules, domains: [...config.modules.domains, extra] } })
  const folder = mkdtempSync(path.join(tmpdir(), 'v7-charts-'))
  try {
    const src = path.join(folder, 'src')
    for (const [file, contents] of [['lending/book/index.ts', "import '../../returns/batch/index.ts'"],
      ['returns/batch/index.ts', "import '../../catalogue/index.ts'"], ['catalogue/index.ts', 'export {}']] as const) {
      mkdirSync(path.dirname(path.join(src, file)), { recursive: true })
      writeFileSync(path.join(src, file), contents)
    }
    const diagrams = [
      ['modules', 'lending --> returns\nreturns --> catalogue'],
      ['lending-components', 'book --> returns'],
      ['returns-components', 'batch --> catalogue'],
      ['events', 'batch --> Sent{{Sent}}'],
    ]
    writeFileSync(path.join(folder, 'contracts.md'), diagrams.map(([name, edges]) =>
      ['```mermaid', 'flowchart LR', '%% contract: ' + name, edges, '```'].join('\n')).join('\n\n'))
    const model = configuredModel(extended, configuredLayout(extended), buildImportGraph, configuredEvents(extended).readManifest)
    const result = model.extractDiagrams(src, folder)
    assert.deepEqual(result.map(diagram => [diagram.name, diagram.edges]), [
      ['modules', ['lending --> returns', 'returns --> catalogue']],
      ['lending-components', ['book --> returns']], ['returns-components', ['batch --> catalogue']], ['events', []],
    ])
    assert.deepEqual(model.summaryDiagrams(result), ['design vs code: modules 2/2 edges built',
      'design vs code: lending-components 1/1 edges built', 'design vs code: returns-components 1/1 edges built',
      'design vs code: events 0/1 edges built'])
    assert.match(model.renderDiagrams(result, undefined), /## returns-components/)
    assert.throws(() => model.extractActual(src, folder), /requires exactly one component graph/)

    const flat = validateLibraryConfig({ ...extended, modules: { ...extended.modules,
      domains: extended.modules.domains.filter(domain => 'component' in domain.layout) },
      publishers: { ...extended.publishers, sites: [] }, flows: { webParticipants: [] }, dotnet: { ...extended.dotnet, rootAllowances: [] } })
    const flatModel = configuredModel(flat, configuredLayout(flat), buildImportGraph, configuredEvents(flat).readManifest)
    assert.deepEqual(flatModel.extractDiagrams(path.join(folder, 'absent'), folder).map(diagram => diagram.name), ['modules', 'events'])
    assert.throws(() => flatModel.extractActual(src, folder), /requires exactly one component graph/)
  } finally { rmSync(folder, { recursive: true, force: true }) }
})
