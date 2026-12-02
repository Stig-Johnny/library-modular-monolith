import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { configuredNode } from './configured-node.ts'
import { configuredDotnetExtractor } from './dotnet-extract.ts'
import { extractDotnet } from './fixtures/v7-legacy/dotnet-extract.ts'
import { validateLibraryConfig, type LibraryConfig } from './engine/config.ts'
import { readConfigFile } from './engine/config-data.ts'
import { configuredDotnetLayout } from './engine/dotnet-layout.ts'
import { checkModules } from './fixtures/v7-legacy/g1-modules.ts'
import { loadRepositoryConfig } from './repository-config.ts'
import { compareOutcomes } from './test-support/gate-cases.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const spec = path.join(import.meta.dirname, 'migration')
const placement = { factorySuffix: 'Store.cs' }

function newsroom(run: (config: LibraryConfig, src: string, contracts: string, files: Record<string, string>) => void) {
  const config = validateLibraryConfig(readConfigFile(spec, 'newsroom-policy.json'))
  const files: Record<string, string> = JSON.parse(readFileSync(path.join(spec, 'newsroom-csharp.json'), 'utf8'))
  const root = mkdtempSync(path.join(tmpdir(), 'newsroom-csharp-'))
  const src = path.join(root, config.roots.dotnet, config.roots.dotnetSource)
  const contracts = path.join(root, config.roots.contracts)
  try {
    for (const [file, text] of Object.entries(files)) {
      const target = path.join(src, file)
      mkdirSync(path.dirname(target), { recursive: true })
      writeFileSync(target, text)
    }
    mkdirSync(contracts, { recursive: true })
    writeFileSync(path.join(contracts, 'contracts.md'), readFileSync(path.join(spec, 'newsroom-contracts.md'), 'utf8'))
    run(config, src, contracts, files)
  } finally { rmSync(root, { force: true, recursive: true }) }
}

test('newsroom C# layout, namespace, event and table ownership produce the expected diagrams', () => {
  newsroom((config, src, contracts) => {
    const gates = configuredDotnetExtractor(config, placement)
    const model = gates.extractDotnet(src, contracts)
    assert.deepEqual(model.violations, [])
    assert.deepEqual(model.modules.built, ['boot --> feed', 'boot --> platform', 'boot --> press', 'press --> feed'])
    assert.deepEqual(model.components.built, ['desk --> story', 'story --> feed'])
    assert.deepEqual(model.components.notBuilt, ['desk --> proof'])
    assert.deepEqual(model.events.built, ['PaperLoaded --> story', 'feed --> PaperLoaded'])
    assert.deepEqual(model.data.built, ['feed --> articles', 'proof --> corrections', 'story --> impressions'])
    assert.deepEqual(gates.dotnetSummaryLines(model), [
      'design vs code: dotnet desks 4/4 edges built',
      'design vs code: dotnet workgroups 2/3 edges built',
      'design vs code: dotnet bulletins 2/2 edges built',
      'design vs code: dotnet records 3/3 edges built',
    ])
    const layout = configuredDotnetLayout(config, placement.factorySuffix)
    assert.deepEqual(layout.placeOf('News.Press/Copy/Records/Delivery.cs'), { module: 'press', component: 'story', namespace: 'News.Press.Copy' })
    assert.deepEqual(layout.tierOf('News.Press/Proofs/Signoff.cs'), { component: 'proof', layer: null })
    assert.deepEqual(layout.namespacePlace('News.Press.Copy'), { module: 'press', component: 'story' })
  })
})

test('C# SQL methods and file access follow their configured scopes in newsroom sources', () => {
  newsroom((config, src, contracts, files) => {
    const gates = configuredDotnetExtractor(config, placement)
    const store = 'News.Wire/WireStore.cs'
    const text = files[store]
    assert.ok(text)
    writeFileSync(path.join(src, store), text.replace('SELECT id FROM articles', 'SELECT id FROM impressions'))
    const archive = 'News/Archive.cs'
    writeFileSync(path.join(src, archive), 'namespace News;\nclass Archive { bool Present() => System.IO.File.Exists("paper"); }\n')
    const baseline = gates.extractDotnet(src, contracts)
    assert.ok(baseline.violations.some(v => v.file === store && v.rule === 'CS-factory-sql' && v.message.includes('story')))
    assert.ok(baseline.violations.some(v => v.file === archive && v.rule === 'CS-builtin'))
    const changed = structuredClone(config)
    changed.modules.composition.dotnetEntry = 'Archive.cs'
    const moved = configuredDotnetExtractor(validateLibraryConfig(changed), placement).extractDotnet(src, contracts)
    assert.equal(moved.violations.filter(v => v.file === archive && v.rule === 'CS-builtin').length, 0)
    assert.ok(moved.violations.some(v => v.file === 'News/Launch.cs' && v.rule === 'CS-builtin'))
    const differences: string[] = []
    assert.throws(() => compareOutcomes('C# writer path', () => baseline, () => moved, differences), /gate results differ/)
    assert.deepEqual(differences, ['C# writer path'])
  })
})

test('the C# model records edges separately for each nested module and also supports flat-only layouts', () => {
  newsroom((config, src, contracts, files) => {
    const changed = structuredClone(config)
    const feed = changed.modules.domains.find(domain => domain.id === 'feed')
    assert.ok(feed)
    feed.layout = { kind: 'nested', root: 'coordinator', contract: 'assignments', nodeComponentFace: 'brief.ts',
      components: [{ id: 'reporter', nodeDirectory: 'journalists', dotnetFolder: 'Gather' }], dotnetComponentOrder: ['reporter'] }
    writeFileSync(path.join(contracts, 'assignments.md'),
      '```mermaid\nflowchart LR\n  %% contract: assignments\n  coordinator --> reporter\n```\n')
    const dir = path.join(src, 'News.Wire/Gather')
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, 'Author.cs'), 'namespace News.Wire.Gather;\npublic sealed class Author { }\n')
    const topics = 'News.Wire/Topics.cs'
    const manifest = files[topics]
    assert.ok(manifest)
    writeFileSync(path.join(src, topics), 'using News.Wire.Gather;\n' + manifest)
    const gates = configuredDotnetExtractor(validateLibraryConfig(changed), placement)
    const result = gates.extractDiagrams(src, contracts)
    assert.deepEqual(result.violations, [])
    assert.deepEqual(result.diagrams.map(diagram => diagram.name), ['desks', 'assignments', 'workgroups', 'bulletins', 'records'])
    assert.deepEqual(result.diagrams.find(d => d.name === 'assignments')?.comparison.built, ['coordinator --> reporter'])
    assert.deepEqual(result.diagrams.find(d => d.name === 'workgroups')?.comparison.built, ['desk --> story', 'story --> feed'])

    const flat = structuredClone(config)
    const press = flat.modules.domains.find(domain => domain.id === 'press')
    assert.ok(press)
    press.layout = { kind: 'flat', component: 'press' }
    flat.flows.webParticipants = []
    const unbuilt = configuredDotnetExtractor(validateLibraryConfig(flat), placement).extractDiagrams(path.join(src, 'absent'), contracts)
    assert.deepEqual(unbuilt.diagrams.map(diagram => diagram.name), ['desks', 'bulletins', 'records'])
    assert.deepEqual(unbuilt.violations, [])
  })
})

test('the C# table list binds the property and its file independently of its enclosing class', () => {
  newsroom((config, src, contracts, files) => {
    const table = 'News.Core/Relations.cs'
    const text = files[table]
    assert.ok(text)
    const gates = configuredDotnetExtractor(config, placement)
    const expected = gates.extractDotnet(src, contracts)
    writeFileSync(path.join(src, table), text.replace('class Registry', 'class Inventory'))
    assert.deepEqual(gates.extractDotnet(src, contracts), expected)
    writeFileSync(path.join(src, table), text.replace('Relations {', 'Columns {'))
    const result = gates.extractDotnet(src, contracts)
    assert.deepEqual(result.violations.map(v => [v.file, v.rule]), [[table, 'CS-table-list']])
  })
})

test('each changed C# binding alters the finding or edge attached to its own fixture input', () => {
  newsroom((config, src, contracts) => {
    const baseline = configuredDotnetExtractor(config, placement).extractDotnet(src, contracts)
    const changes: { label: string; alter(config: LibraryConfig): void; file: string; rule: string }[] = [
      { label: 'layer directory', alter: c => {
        const layer = c.layers.find(item => item.id === 'storage')
        assert.ok(layer)
        layer.dotnetFolder = 'Archive'
      }, file: 'News.Press/Copy/Records/Delivery.cs', rule: 'CS-layout' },
      { label: 'manifest type', alter: c => { c.dotnet.bindings.manifest = 'Dispatch' },
        file: 'News.Wire/Topics.cs', rule: 'CS-manifest-literal' },
      { label: 'factory owner method', alter: c => { c.dotnet.bindings.createOwner = 'GrantOwner' },
        file: 'News.Press/PressVault.cs', rule: 'CS-data-edge' },
    ]
    for (const { label, alter, file, rule } of changes) {
      const changed = structuredClone(config)
      alter(changed)
      const result = configuredDotnetExtractor(validateLibraryConfig(changed), placement).extractDotnet(src, contracts)
      assert.ok(result.violations.some(v => v.file === file && v.rule === rule), label)
      const differences: string[] = []
      assert.throws(() => compareOutcomes(label, () => baseline, () => result, differences), /gate results differ/)
      assert.deepEqual(differences, [label])
    }
  })
})

test('D40 belongs only to the configured C# root file and never changes the Node graph', () => {
  const { library, build } = loadRepositoryConfig(repo)
  const src = path.join(repo, library.roots.dotnet, library.roots.dotnetSource)
  const contracts = path.join(repo, library.roots.contracts)
  const find = (config: LibraryConfig) => configuredDotnetExtractor(config, build.placement).extractDotnet(src, contracts)
  const expected = extractDotnet(src, contracts)
  assert.deepEqual(find(library), expected)
  const changed = structuredClone(library)
  const grant = changed.dotnet.rootAllowances.find(item => item.module === 'lending')
  assert.ok(grant)
  grant.targets = grant.targets.filter(id => id !== 'catalogue')
  const result = find(validateLibraryConfig(changed))
  assert.deepEqual(result.components.notDesigned, ['root --> catalogue'])
  assert.ok(result.violations.some(v => v.rule === 'CS-component-edge' && v.file === 'Library.Lending/LendingModule.cs'))
  const differences: string[] = []
  assert.throws(() => compareOutcomes('C# D40', () => expected, () => result, differences), /gate results differ/)
  assert.deepEqual(differences, ['C# D40'])
  const node = path.join(import.meta.dirname, 'fixtures/g1/root-imports-catalogue/src')
  const forbidden = checkModules(node, contracts)
  assert.ok(forbidden.some(v => v.rule === 'G1-component-edge'))
  assert.deepEqual(configuredNode(changed).checkModules(node, contracts), forbidden)
})

test('C# extraction recognizes a conventional shared-project factory and requires a known project', () => {
  const { library, build } = loadRepositoryConfig(repo)
  const layout = configuredDotnetLayout(library, build.placement.factorySuffix)
  assert.equal(layout.factoryModule('Library.Commons/CommonsDatabase.cs'), 'commons')
  assert.equal(layout.factoryModule('Library.Unknown/UnknownDatabase.cs'), undefined)
  assert.equal(layout.factoryModule('Library.Commons/OtherDatabase.cs'), undefined)
})

test('a C# component namespace has one owner across production projects and the test assembly', () => {
  const config = validateLibraryConfig(readConfigFile(spec, 'newsroom-policy.json'))
  const collision = 'News.Press.Copy'
  const feedModule = (changed: LibraryConfig) => {
    const feed = changed.modules.domains.find(domain => domain.id === 'feed')
    assert.ok(feed)
    return feed
  }
  const changes: ((changed: LibraryConfig) => void)[] = [
    changed => { feedModule(changed).dotnetProject = collision },
    changed => { changed.modules.composition.dotnetProject = collision },
    changed => { changed.modules.kernel.dotnetProject = collision },
    changed => {
      changed.dotnet.testAssembly = collision
      changed.dotnet.tests.support = collision + '/Setup/Desk.cs'
    },
  ]
  for (const change of changes) {
    const changed = structuredClone(config)
    change(changed)
    assert.throws(() => validateLibraryConfig(changed), /duplicate \.NET project or component namespace: News\.Press\.Copy$/)
  }
  // Sharing namespace prefixes is legal. The full project owns its descendants, while its
  // parent component keeps references whose next segment does not name that project.
  feedModule(config).dotnetProject = collision + '.Wire'
  const layout = configuredDotnetLayout(validateLibraryConfig(config), placement.factorySuffix)
  assert.deepEqual(layout.namespacePlace(collision + '.Wire'), { module: 'feed', component: null })
  assert.deepEqual(layout.namespacePlace(collision + '.Wire.Internal'), { module: 'feed', component: null })
  assert.deepEqual(layout.namespacePlace(collision + '.Wireframe'), { module: 'press', component: 'story' })
  assert.deepEqual(layout.namespacePlace(collision), { module: 'press', component: 'story' })
})
