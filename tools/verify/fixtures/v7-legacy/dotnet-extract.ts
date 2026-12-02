// The C# design-vs-code extractor (P9-6). It reads the module, lending-component, event and table edges of
// apps/dotnet/src and compares them with the same contracts, through the same comparer, as the Node
// extractor. By D39 an edge the contracts do not have fails the check, naming its file and line, as G1-G4 do
// for Node. It reads text only, through codeView (comments and literal text blanked, offsets kept), and runs
// nothing. Modules come from namespace references, not project references: "built" means used, as in Node,
// and the compiler and the pinned project files already refuse an undeclared project reference. Since #94 it
// also holds G2 for C#: the layer references and built-ins of each layer file (layers.md).
import { elementAt, group } from '../../checked.ts'
import { placeEdges, summaryLine, type Place } from './extract.ts'
import { checkStatement, designedTables } from './g4-data.ts'
import type { LibraryConfig } from '../../engine/config.ts'
import { configuredDotnetLayout, type DotnetLayout } from '../../engine/dotnet-layout.ts'
import { runDotnetExtractor, readOutsideNamespaces, type DotnetExtractionPolicy, type DotnetResult } from '../../engine/dotnet-extraction.ts'
import { configuredOwnership } from '../../engine/sql-ownership.ts'

export { filesUnder, plainString, FILE_TYPES, NATIVE_WORDS, type DotnetResult, type DotnetViolation } from '../../engine/dotnet-extraction.ts'

/** Each project directory under src/ and the module it is. */
const PROJECT_MODULES: ReadonlyMap<string, string> = new Map([
  ['Library', 'main'],
  ['Library.Commons', 'commons'],
  ['Library.Catalogue', 'catalogue'],
  ['Library.Lending', 'lending'],
])

/** Lending's component folders, Node's lending/<component>/ directories. */
const LENDING_FOLDERS: ReadonlyMap<string, string> = new Map([
  ['Book', 'book'],
  ['Patron', 'patron'],
  ['DailySheet', 'dailysheet'],
  ['PatronProfile', 'patronprofile'],
])

/** The two manifests, Node's catalogue/module.ts and lending/module.ts. */
const MANIFEST_FILES = ['Library.Catalogue/CatalogueModule.cs', 'Library.Lending/LendingModule.cs']

// P9-6 review R7 and #94 review Y1: Node's lending/ and catalogue/ hold only index.ts, database.ts and module.ts
// at their top (layout.ts), so each C# module's top holds only its module file, its factory and TestAccess.cs.
const TOP_FILES: ReadonlyMap<string, { name: string; files: readonly string[] }> = new Map([
  ['lending', { name: 'Lending', files: ['LendingModule.cs', 'LendingDatabase.cs', 'TestAccess.cs'] }],
  ['catalogue', { name: 'Catalogue', files: ['CatalogueModule.cs', 'CatalogueDatabase.cs', 'TestAccess.cs'] }],
])

// G2 for C# (#94): a component's layer folders (layers.md), Catalogue's directly under it, Lending's under
// each component. Catalogue's face is CatalogueModule.cs (Node's catalogue/index.ts); a file directly in a
// Lending component folder is that component's face (Node's lending/<component>/index.ts).
const LAYER_FOLDERS: ReadonlyMap<string, string> = new Map([
  ['Domain', 'domain'],
  ['Application', 'application'],
  ['Infrastructure', 'infrastructure'],
  ['Web', 'web'],
])
const CATALOGUE_FACE = 'Library.Catalogue/CatalogueModule.cs'

// Built-ins a layer may not use, as G2 allows a layer no Node built-in (layers.md). Every review round found
// another System namespace that reaches files (System.Xml, System.Data, System.Formats.Tar, System.Resources,
// System.Runtime.Loader: #94 confirm Z1, Z2), so a name the file writes is an allow-list: a using directive
// may import only these namespaces, and a qualified System name must stay inside one of them (#94 review Y7:
// System.Diagnostics.CodeAnalysis, the nullable-analysis attributes, runs nothing). Microsoft and SQLitePCL
// names are refused outright.
const ALLOWED_NAMESPACES = ['System', 'System.Collections', 'System.Collections.Generic', 'System.Collections.ObjectModel',
  'System.Collections.Immutable', 'System.Linq', 'System.Globalization', 'System.Text', 'System.Text.RegularExpressions',
  'System.Numerics', 'System.Diagnostics.CodeAnalysis']

// D50 (owner, 2026-11-30, "Main.cs only (Recommended)"): the flow log writer is private in Library/Main.cs,
// the one C# file that may name these three file types (unqualified or as System.IO.<Type> in code; never in
// a using directive). Every other file type stays refused there, and every other file keeps its rule: the
// twin of D46, which allows node:fs in main.ts only.
const MAIN_FILE = 'Library/Main.cs'
const MAIN_FILE_TYPES: ReadonlySet<string> = new Set(['File', 'Directory', 'Path'])
const NO_FILE_TYPES: ReadonlySet<string> = new Set()

// Manifest's two members (Commons/Event.cs): a with-expression that sets one builds another manifest.
const MANIFEST_MEMBERS: ReadonlySet<string> = new Set(['Publishes', 'Handles'])

// D40 (owner, 2026-11-30, "C#-only allowance (Recommended)"): C# has no re-exports, so the lending root
// names the Commons and Catalogue types its components hand it (Bus, Clock, Result, BookId); Node's
// lending/index.ts reaches the same types through the components' faces, which G1 does not count. Only
// these two edges, and only from the root file: any other root edge still fails, and the diagram and
// Node's G1 rule stay as they are.
const ROOT_FILE = 'Library.Lending/LendingModule.cs'
const ROOT_ALLOWANCE: ReadonlySet<string> = new Set(['root --> commons', 'root --> catalogue'])

// S-10 for C#: Commons' table list, read as `All { get; } = new[] { "<table>", ... }`.
const TABLE_LIST_FILE = 'Library.Commons/Tables.cs'
const TABLE_LIST = ['All', '{', 'get', ';', '}', '=', 'new', '[', ']']

// A module's factory, as the repository gate names it (P9-2 security review S3): Library.<P>/<P>Database.cs.
const FACTORY = /^Library\.([A-Za-z]+)\/\1Database\.cs$/

/** Where a file sits for G2: its component (catalogue's is catalogue) and layer, or null for the face. */
type Tier = { component: string; layer: string | null }

/**
 * A file's module, lending component and required namespace, from its place: src/Library/** is `Library`;
 * a project's top-level file and a Catalogue or Commons subfolder (layers there, one namespace) keep the
 * project namespace; a Lending folder is a component with its own namespace. LendingModule.cs is lending's
 * root (Node's lending/index.ts); the factory and TestAccess.cs are no component, as database.ts and module.ts.
 */
function placeOf(file: string): (Place & { namespace: string }) | { problem: string } {
  const parts = file.split('/')
  const project = elementAt(parts, 0)
  const module = PROJECT_MODULES.get(project)
  if (parts.length === 1 || module === undefined) {
    return { problem: `a C# file outside the projects (${[...PROJECT_MODULES.keys()].join(', ')})` }
  }
  const top = TOP_FILES.get(module)
  if (top !== undefined && parts.length === 2 && !top.files.includes(elementAt(parts, 1))) {
    return { problem: `a top-level ${top.name} file is one of ${top.files.join(', ')}, as Node's ${module}/ holds only index.ts, database.ts and module.ts` }
  }
  if (module !== 'lending' || parts.length === 2) {
    const root = module === 'lending' && parts[1] === 'LendingModule.cs'
    return { module, component: root ? 'root' : null, namespace: project }
  }
  const folder = elementAt(parts, 1)
  const component = LENDING_FOLDERS.get(folder)
  if (component === undefined) {
    return { problem: `${project}/${folder} is not a lending component folder (${[...LENDING_FOLDERS.keys()].join(', ')})` }
  }
  return { module, component, namespace: `${project}.${folder}` }
}

/** The module and lending component a referenced namespace belongs to, or null outside the projects. */
function namespacePlace(namespace: string): Place | null {
  const parts = namespace.split('.')
  if (parts[0] !== 'Library') return null
  if (parts.length === 1) return { module: 'main', component: null }
  const module = PROJECT_MODULES.get(`Library.${elementAt(parts, 1)}`)
  if (module === undefined) return null
  if (module !== 'lending') return { module, component: null }
  if (parts.length === 2) return { module, component: 'root' }
  return { module, component: LENDING_FOLDERS.get(elementAt(parts, 2)) ?? null }
}

/**
 * A file's component and layer for G2, as layout.ts reads Node's: Library.Catalogue/<Layer>/** and
 * Library.Lending/<Component>/<Layer>/** are layer files, CatalogueModule.cs and a file directly in a Lending
 * component folder are faces, and any other folder there is a violation. Commons, Library/, the factories,
 * the lending root and TestAccess.cs are no layer (Node: commons, main, factory, root and manifest roles).
 */
function tierOf(file: string): Tier | { problem: string } | null {
  const parts = file.split('/')
  const lending = parts[0] === 'Library.Lending'
  if (parts[0] !== 'Library.Catalogue' && !(lending && parts.length >= 3)) return null
  const component = lending ? LENDING_FOLDERS.get(elementAt(parts, 1)) : 'catalogue'
  const at = lending ? 2 : 1
  // An unknown Lending folder is already a violation of its place.
  if (component === undefined) return null
  if (parts.length === at + 1) return lending || file === CATALOGUE_FACE ? { component, layer: null } : null
  const layer = LAYER_FOLDERS.get(elementAt(parts, at))
  if (layer === undefined) {
    return { problem: `${parts.slice(0, at + 1).join('/')} is not a layer folder (${[...LAYER_FOLDERS.keys()].join(', ')})` }
  }
  return { component, layer }
}

/** The module whose factory the file is, or undefined for any other file. */
function factoryModule(file: string): string | undefined {
  const factory = FACTORY.exec(file)
  return factory === null ? undefined : PROJECT_MODULES.get(`Library.${group(factory, 1)}`)
}

const layout: DotnetLayout = {
  projectModules: PROJECT_MODULES,
  componentContracts: new Map([['lending', 'lending-components']]),
  manifestFiles: MANIFEST_FILES,
  mainFile: MAIN_FILE,
  tableListFile: TABLE_LIST_FILE,
  namespaceExample: 'Library.X',
  knownName: name => name.startsWith('Library.'),
  isKernel: file => file.startsWith('Library.Commons/'),
  rootAllows: (file, edge) => file === ROOT_FILE && ROOT_ALLOWANCE.has(edge),
  builtinRole(file, tier) {
    if (tier !== null) return tier.layer ?? 'face'
    if (file === ROOT_FILE) return 'root'
    return file.startsWith('Library/') ? 'main' : null
  },
  nodeFactory: () => 'database.ts',
  placeOf, namespacePlace, tierOf, factoryModule, placeEdges,
}

const original: DotnetExtractionPolicy = {
  layout,
  contracts: { modules: 'modules', layers: 'layers', events: 'events', data: 'data' },
  namespaces: ALLOWED_NAMESPACES, systemTypes: true,
  fileTypes: file => file === MAIN_FILE ? MAIN_FILE_TYPES : NO_FILE_TYPES,
  manifestType: 'Manifest', isManifest: word => word === 'Manifest',
  isManifestMember: word => MANIFEST_MEMBERS.has(word),
  manifestArgs: '<publishes>, <handles>',
  isStatement: word => word === 'Exec' || word === 'Prepare',
  ownerMethod: 'CreateOwnerSql', isOwnerMethod: word => word === 'CreateOwnerSql',
  tableTitle: 'Tables.All', tableProperty: 'All', tablePattern: TABLE_LIST,
  factoryTypeLayer: 'infrastructure', portNames: 'Clock, IdGenerator',
  designedTables, checkStatement,
}

export const { extractDotnet } = runDotnetExtractor(original)

/** The namespace restrictions shared with the existing C# test gate. */
export function outsideNamespaces(file: string, text: string, microsoft: readonly string[]) {
  return readOutsideNamespaces(original, file, text, microsoft)
}

/** The C# design-vs-code lines, worded as the Node ones (summaryLine). */
export function dotnetSummaryLines(result: DotnetResult): string[] {
  return [
    summaryLine('dotnet modules', result.modules),
    summaryLine('dotnet lending-components', result.components),
    summaryLine('dotnet events', result.events),
    summaryLine('dotnet data', result.data),
  ]
}

export function configuredDotnetExtractor(config: LibraryConfig, placement: { factorySuffix: string }) {
  const layout = configuredDotnetLayout(config, placement.factorySuffix)
  const { bindings, namespaces } = config.dotnet
  const allowedFiles = new Set(config.dotnet.mainFileTypes)
  const statements = new Set([bindings.execute, bindings.prepare])
  const setters = new Set([bindings.publishes, bindings.handles])
  const argument = (member: string) => '<' + member.charAt(0).toLowerCase() + member.slice(1) + '>'
  const policy: DotnetExtractionPolicy = {
    layout, contracts: config.contracts, namespaces, systemTypes: namespaces.includes('System'),
    fileTypes: file => file === layout.mainFile ? allowedFiles : NO_FILE_TYPES,
    manifestType: bindings.manifest, isManifest: word => word === bindings.manifest,
    isManifestMember: word => setters.has(word),
    manifestArgs: [argument(bindings.publishes), argument(bindings.handles)].join(', '),
    isStatement: word => statements.has(word), ownerMethod: bindings.createOwner,
    isOwnerMethod: word => word === bindings.createOwner,
    tableTitle: config.diagnostics.tableType + '.' + bindings.tableList, tableProperty: bindings.tableList,
    tablePattern: [bindings.tableList, '{', 'get', ';', '}', '=', 'new', '[', ']'],
    factoryTypeLayer: config.node.factoryTypeImporterLayer,
    portNames: [config.diagnostics.clock, config.diagnostics.idGenerator].join(', '),
    ...configuredOwnership(config),
  }
  return { ...runDotnetExtractor(policy),
    outsideNamespaces: (file: string, text: string, microsoft: readonly string[]) =>
      readOutsideNamespaces(policy, file, text, microsoft) }
}
