import type { Contract, FlowchartContract } from '../contracts.ts'
import { listOf, record, relativePath, schemaVersion, spelling, stringsOf, unique } from './config-data.ts'

// Contract nodes use the identifier grammar in contracts.ts. Diagram selectors may contain hyphens.
const id = spelling(/^[A-Za-z][A-Za-z0-9_]*$/)
const selector = spelling(/^[A-Za-z][A-Za-z0-9_-]*$/)
const identifier = spelling(/^[A-Za-z_][A-Za-z0-9_]*$/)
const nodeName = spelling(/^[A-Za-z_$][A-Za-z0-9_$]*$/)
const dotted = spelling(/^[A-Za-z_][A-Za-z_0-9]*(?:\.[A-Za-z_][A-Za-z_0-9]*)*$/)
const builtin = spelling(/^node:[a-z0-9_]+(?:\/[a-z0-9_]+)*$/)
// Only transaction boundaries may bypass ordinary G4 statement analysis in a Node factory.
const transactionControl = spelling(/^(?:BEGIN(?: (?:DEFERRED|IMMEDIATE|EXCLUSIVE))?|COMMIT|ROLLBACK)$/)
const tsFile = spelling(/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.ts$/)
const csFile = spelling(/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.cs$/)
const directory = spelling(/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/)
const component = record({ id, nodeDirectory: directory, dotnetFolder: identifier })
const flat = record({ kind: spelling(/^flat$/), component: id })
const nested = record({
  kind: spelling(/^nested$/), root: id, contract: selector, nodeComponentFace: tsFile,
  components: listOf(component), dotnetComponentOrder: stringsOf(id),
})

function layout(input: unknown, label: string) {
  if (input && typeof input === 'object' && 'kind' in input && input.kind === 'flat') return flat(input, label)
  return nested(input, label)
}

const domain = record({
  id, displayName: identifier, nodeDirectory: directory, nodeFace: tsFile, nodeFactory: tsFile, nodeManifest: tsFile,
  dotnetProject: dotted, dotnetManifest: csFile, dotnetFactory: csFile, dotnetExtraTopFiles: stringsOf(csFile), layout,
})
const layer = record({ id, nodeDirectory: directory, dotnetFolder: identifier })
const layerGrant = record({ layer: id, imports: stringsOf(builtin), typeOnly: stringsOf(builtin) })
const schema = record({
  schemaVersion,
  roots: record({ apps: relativePath, nodeSource: relativePath, nodeTests: relativePath, dotnet: relativePath, dotnetSource: relativePath,
    dotnetTests: relativePath, contracts: relativePath, verifier: relativePath }),
  contracts: record({ modules: selector, layers: selector, events: selector, data: selector }),
  modules: record({
    composition: record({ id, nodeEntry: tsFile, dotnetProject: dotted, dotnetEntry: csFile }),
    kernel: record({ id, nodeDirectory: directory, nodeFace: tsFile, dotnetProject: dotted, dotnetTableFile: csFile }),
    domains: listOf(domain),
  }),
  publishers: record({ nodeMember: nodeName, dotnetMember: identifier, nodeBus: relativePath, dotnetBus: relativePath,
    sites: listOf(record({ module: id, component: id, nodeFile: relativePath, dotnetFile: relativePath })) }),
  layers: listOf(layer),
  node: record({
    bindings: record({ manifest: nodeName, publishes: nodeName, handles: nodeName, sqlTag: nodeName,
      execute: nodeName, prepare: nodeName, checkedCallback: nodeName, flowWriter: nodeName }),
    factoryTypeImporterLayer: id,
    builtins: record({ composition: stringsOf(builtin), factory: stringsOf(builtin), layers: listOf(layerGrant) }),
    mainHazards: stringsOf(dotted), factoryTransactions: stringsOf(transactionControl),
    tests: record({ support: relativePath, tools: stringsOf(relativePath), builtins: stringsOf(builtin),
      readers: stringsOf(nodeName), supportExtra: stringsOf(nodeName) }),
  }),
  dotnet: record({
    bindings: record({ manifest: identifier, publishes: identifier, handles: identifier, tableList: identifier,
      createOwner: identifier, execute: identifier, prepare: identifier }),
    testAssembly: dotted, namespaces: stringsOf(dotted), mainFileTypes: stringsOf(identifier),
    rootAllowances: listOf(record({ module: id, targets: stringsOf(id) })),
    tests: record({ support: relativePath, namespaces: stringsOf(dotted), readers: stringsOf(dotted),
      supportCreate: dotted, requiredResultMember: identifier, supportDelete: dotted }),
  }),
  flows: record({ webParticipants: stringsOf(id) }),
  clones: record({ roots: stringsOf(relativePath), excludedDirectories: stringsOf(directory), baseline: relativePath }),
  generator: relativePath,
  // These names are used in advice printed to a reader. They are never source matchers.
  diagnostics: record({ sqlReceiver: nodeName, clock: identifier, idGenerator: identifier, tableType: identifier,
    sqlCapability: identifier, sqlMethod: identifier }),
})
export type LibraryConfig = ReturnType<typeof schema>

function references(values: string[], allowed: string[], label: string): void {
  for (const value of values) {
    if (!allowed.includes(value)) throw new Error(label + ': unknown reference ' + value)
  }
}

function nonempty<T>(values: T[], label: string): void {
  if (!values.length) throw new Error(label + ': expected at least one entry')
}

function scopedFile(file: string, dir: string, suffix: string): void {
  if (!file.startsWith(dir + '/') || !file.endsWith(suffix)) {
    throw new Error(file + ': expected ' + suffix + ' under ' + dir)
  }
}

function separatePaths(paths: string[], label: string): void {
  unique(paths, label)
  for (const dir of paths) {
    if (paths.some(other => other.startsWith(dir + '/'))) throw new Error(label + ': overlapping roots')
  }
}

function validateRoots(config: LibraryConfig): void {
  const { roots, node, dotnet } = config
  separatePaths([roots.dotnet, roots.nodeSource, roots.nodeTests, roots.verifier, roots.contracts], 'repository roots')
  separatePaths([roots.dotnetSource, roots.dotnetTests], '.NET subtrees')
  scopedFile(config.clones.baseline, roots.verifier, '.json')
  scopedFile(config.generator, roots.verifier, '.ts')
  // G8 can grant only the reviewed facade files, even when the verifier directory moves.
  references(node.tests.tools, ['contracts.ts', 'flows.ts'].map(name => roots.verifier + '/' + name), 'Node test tools')
  if (!node.tests.support.endsWith('.ts')) throw new Error('Node support must be a .ts file')
  scopedFile(dotnet.tests.support, dotnet.testAssembly, '.cs')
  nonempty(config.clones.roots, 'clone roots')
  separatePaths(config.clones.roots, 'clone roots')
}

function validateModules(config: LibraryConfig): void {
  const { composition, kernel, domains } = config.modules
  nonempty(domains, 'domain modules')
  const modules = [composition, kernel, ...domains]
  const ids = modules.map(module => module.id)
  unique(ids, 'module ids')
  const projectNames = [...modules.map(module => module.dotnetProject), config.dotnet.testAssembly]
  unique(projectNames, '.NET projects')
  const namespaces = new Set(projectNames)
  unique([composition.nodeEntry, kernel.nodeDirectory, ...domains.map(module => module.nodeDirectory)], 'Node module locations')
  const diagrams = Object.values(config.contracts)
  const owners: string[] = []
  const nestedModules: string[] = []
  for (const module of domains) {
    unique([module.nodeFace, module.nodeManifest, module.nodeFactory], module.id + ' Node module files')
    unique([module.dotnetManifest, module.dotnetFactory, ...module.dotnetExtraTopFiles], module.id + ' C# module files')
    const binding = module.layout
    if ('component' in binding) {
      if (binding.component !== module.id) throw new Error(module.id + ': flat component must be its module')
      unique([module.nodeFace, module.nodeManifest, module.nodeFactory, ...config.layers.map(item => item.nodeDirectory)],
        module.id + ' flat Node locations')
      unique([module.dotnetManifest, module.dotnetFactory, ...module.dotnetExtraTopFiles, ...config.layers.map(item => item.dotnetFolder)],
        module.id + ' flat C# locations')
      owners.push(binding.component)
      continue
    }
    nestedModules.push(module.id)
    diagrams.push(binding.contract)
    const components = binding.components.map(part => part.id)
    nonempty(components, module.id + ' components')
    unique([binding.root, ...components, ...ids], module.id + ' component graph ids')
    unique([binding.nodeComponentFace, ...config.layers.map(item => item.nodeDirectory)], module.id + ' component face and layers')
    unique([...binding.components.map(part => part.nodeDirectory), module.nodeFace, module.nodeManifest, module.nodeFactory],
      module.id + ' Node component locations')
    unique([...binding.components.map(part => part.dotnetFolder), module.dotnetFactory, module.dotnetManifest, ...module.dotnetExtraTopFiles],
      module.id + ' C# component locations')
    for (const part of binding.components) {
      const name = module.dotnetProject + '.' + part.dotnetFolder
      if (namespaces.has(name)) throw new Error('duplicate .NET project or component namespace: ' + name)
      namespaces.add(name)
    }
    references(components, binding.dotnetComponentOrder, '.NET component order')
    references(binding.dotnetComponentOrder, components, '.NET component order')
    owners.push(...components)
  }
  const publishers = config.publishers
  scopedFile(publishers.nodeBus, kernel.nodeDirectory, '.ts')
  scopedFile(publishers.dotnetBus, kernel.dotnetProject, '.cs')
  unique(publishers.sites.map(site => site.nodeFile), 'Node publisher sites')
  unique(publishers.sites.map(site => site.dotnetFile), 'C# publisher sites')
  for (const site of publishers.sites) {
    const domain = domains.find(item => item.id === site.module)
    if (!domain) throw new Error('unknown publisher module: ' + site.module)
    const components = 'component' in domain.layout ? [domain.layout.component] : domain.layout.components.map(c => c.id)
    references([site.component], components, site.module + ' publisher')
    scopedFile(site.nodeFile, domain.nodeDirectory, '.ts')
    scopedFile(site.dotnetFile, domain.dotnetProject, '.cs')
  }
  unique(owners, 'component owners')
  unique(diagrams, 'contract selectors')
  references(config.flows.webParticipants, owners, 'web participants')
  unique(config.dotnet.rootAllowances.map(item => item.module), 'root allowance modules')
  for (const item of config.dotnet.rootAllowances) {
    references([item.module], nestedModules, 'root allowance owner')
    references(item.targets, ids.filter(name => name !== item.module), 'root allowance targets')
  }
}

export function validateLibraryConfig(input: unknown, document = 'config'): LibraryConfig {
  const config = schema(input, document)
  validateRoots(config)
  validateModules(config)
  nonempty(config.layers, 'layers')
  const layerIds = config.layers.map(item => item.id)
  unique(layerIds, 'layer ids')
  unique(config.layers.map(item => item.dotnetFolder), 'C# layer folders')
  unique(config.layers.map(item => item.nodeDirectory), 'Node layer directories')
  const grants = config.node.builtins.layers
  const grantedLayers = grants.map(grant => grant.layer)
  unique(grantedLayers, 'builtin layer grants')
  references([...grantedLayers, config.node.factoryTypeImporterLayer], layerIds, 'layer policy')
  for (const grant of grants) unique([...grant.imports, ...grant.typeOnly], grant.layer + ' imports')
  // The AST reader dispatches all three on the same property access (source.ts).
  const { sqlTag, execute, prepare } = config.node.bindings
  unique([sqlTag, execute, prepare], 'Node database operations')
  for (const api of [config.node.bindings, config.dotnet.bindings]) {
    unique([api.publishes, api.handles], 'manifest members')
  }
  const { execute: csExecute, prepare: csPrepare, createOwner } = config.dotnet.bindings
  unique([csExecute, csPrepare, createOwner], 'C# database operations')
  // D46 allows subsets of the reviewed imports. The extra operations apply to one test support file.
  const nodeTests = config.node.tests
  references(nodeTests.builtins, ['node:assert/strict', 'node:fs', 'node:os', 'node:path', 'node:sqlite', 'node:test'], 'Node test builtins')
  references(nodeTests.readers, ['existsSync', 'readFileSync'], 'Node test readers')
  references(nodeTests.supportExtra, ['mkdtempSync', 'rmSync'], 'Node test support operations')
  // The reader and the support exception may select only the D50 operations that were reviewed.
  const tests = config.dotnet.tests
  references(tests.readers, ['File.ReadAllText', 'File.Exists', 'Path.Combine', 'Path.GetTempPath'], 'C# test readers')
  references(tests.namespaces, ['Microsoft.VisualStudio.TestTools.UnitTesting', 'Microsoft.Data.Sqlite'], 'C# test namespaces')
  references([tests.supportCreate], ['Directory.CreateTempSubdirectory'], 'C# test support creation')
  references([tests.requiredResultMember], ['FullName'], 'C# test support result')
  references([tests.supportDelete], ['Directory.Delete'], 'C# test support cleanup')
  // D50 grants only these System.IO types, and only in the configured composition entry file.
  references(config.dotnet.mainFileTypes, ['File', 'Directory', 'Path'], 'C# composition file types')
  // The G2 namespace review permits a repository to select a subset of these System imports.
  references(config.dotnet.namespaces, [
    'System', 'System.Collections', 'System.Collections.Generic', 'System.Collections.ObjectModel',
    'System.Collections.Immutable', 'System.Linq', 'System.Globalization', 'System.Text',
    'System.Text.RegularExpressions', 'System.Numerics', 'System.Diagnostics.CodeAnalysis',
  ], 'C# System namespaces')
  return config
}

/** Resolve selectors and referenced architecture IDs from the approved diagrams alone. */
export function validateConfigContracts(config: LibraryConfig, contracts: readonly Contract[]): void {
  const graphs = new Map(contracts.filter((item): item is FlowchartContract => item.kind === 'flowchart')
    .map(item => [item.name, item]))
  function graphContains(name: string, ids: string[]): void {
    const graph = graphs.get(name)
    if (!graph) throw new Error('missing flowchart: ' + name)
    references(ids, graph.edges.flatMap(edge => [edge.from, edge.to]), name)
  }
  const { composition, kernel, domains } = config.modules
  graphContains(config.contracts.modules, [composition.id, kernel.id, ...domains.map(module => module.id)])
  graphContains(config.contracts.layers, config.layers.map(item => item.id))
  graphContains(config.contracts.events, [])
  graphContains(config.contracts.data, [])
  for (const module of domains) {
    if ('components' in module.layout) {
      graphContains(module.layout.contract, [module.layout.root, ...module.layout.components.map(item => item.id)])
    }
  }
}
