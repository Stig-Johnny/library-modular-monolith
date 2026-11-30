// The C# design-vs-code extractor (P9-6). It reads the module, lending-component, event and table edges of
// apps/dotnet/src and compares them with the same contracts, through the same comparer, as the Node
// extractor. By D39 an edge the contracts do not have fails the check, naming its file and line, as G1-G4 do
// for Node. It reads text only, through codeView (comments and literal text blanked, offsets kept), and runs
// nothing. Modules come from namespace references, not project references: "built" means used, as in Node,
// and the compiler and the pinned project files already refuse an undeclared project reference. Since #94 it
// also holds G2 for C#: the layer references and built-ins of each layer file (layers.md).
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { elementAt, group } from './checked.ts'
import { loadContracts } from './contracts.ts'
import { codeView, csTokens, lineAt, type CsToken } from './dotnet-build-files.ts'
import { compare, contractEdges, placeEdges, summaryLine, type Comparison, type Place } from './extract.ts'
import { checkStatement, designedTables } from './g4-data.ts'
import type { Violation } from './gate.ts'
import { relativeName } from './layout.ts'

/** A finding in a C# file; `file` is relative to src/, `rule` the id in tools/verify/rules.ts (D52). */
export type DotnetViolation = { rule: string; file: string; line: number; message: string }

export type DotnetResult = {
  modules: Comparison
  components: Comparison
  events: Comparison
  data: Comparison
  violations: DotnetViolation[]
}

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
const REFUSED_ROOTS: ReadonlySet<string> = new Set(['Microsoft', 'SQLitePCL'])
// ImplicitUsings makes System.IO, System.Net.Http and System.Threading visible in every file without a name
// the allow-list could see, so their types that reach the outside are refused by name.
// Grouped by what each reaches (#94 review Y10 and confirm-3 added to them). The C# test rule
// (dotnet-tests.ts) refuses the same file types.
export const FILE_TYPES = ['File', 'Directory', 'Path', 'FileInfo', 'DirectoryInfo', 'FileStream', 'Stream', 'StreamReader',
  'StreamWriter', 'TextReader', 'TextWriter', 'FileSystemWatcher', 'DriveInfo']
// D50 (owner, 2026-11-30, "Main.cs only (Recommended)"): the flow log writer is private in Library/Main.cs,
// the one C# file that may name these three file types (unqualified or as System.IO.<Type> in code; never in
// a using directive). Every other file type stays refused there, and every other file keeps its rule: the
// twin of D46, which allows node:fs in main.ts only.
const MAIN_FILE = 'Library/Main.cs'
const MAIN_FILE_TYPES: ReadonlySet<string> = new Set(['File', 'Directory', 'Path'])
const NO_FILE_TYPES: ReadonlySet<string> = new Set()
// A handler subclass sends requests without naming HttpClient.
const NETWORK_TYPES = ['HttpClient', 'HttpMessageInvoker', 'SocketsHttpHandler', 'HttpMessageHandler', 'HttpClientHandler',
  'DelegatingHandler', 'HttpRequestMessage', 'Socket', 'TcpClient', 'Dns']
const HOST_TYPES = ['Process', 'Console', 'Environment', 'Random', 'RandomNumberGenerator']
const BUILTIN_TYPES: ReadonlySet<string> = new Set([...FILE_TYPES, ...NETWORK_TYPES, ...HOST_TYPES])

// #94 review Y4: P/Invoke runs native code no gate reads, so these words are refused in every file of src
// (and, by the C# test rule, of the tests).
export const NATIVE_WORDS: ReadonlySet<string> = new Set(['DllImport', 'DllImportAttribute', 'LibraryImport',
  'LibraryImportAttribute', 'NativeLibrary', 'InteropServices', 'extern'])

// After `(this`, these words make `this` a value, not an extension method's first parameter.
const NOT_A_TYPE: ReadonlySet<string> = new Set(['as', 'is', 'switch', 'with'])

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

const TYPE_KEYWORDS = new Set(['class', 'struct', 'interface', 'enum', 'record', 'delegate'])

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/

const DICTIONARY = ['new', 'Dictionary', '<', 'string', ',', 'IReadOnlyList', '<', 'string', '>', '>', '(',
  'StringComparer', '.', 'Ordinal', ')']

// A module's factory, as the repository gate names it (P9-2 security review S3): Library.<P>/<P>Database.cs.
const FACTORY = /^Library\.([A-Za-z]+)\/\1Database\.cs$/

// P9-6 review R8: a virtual table (FTS5 ships in e_sqlite3) is a created table too.
const CREATE_TABLE = /\bCREATE\s+(?:TEMP\s+|TEMPORARY\s+|VIRTUAL\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s(]*)/gi

/** One C# file: its raw text (for literals and lines), the tokens of its code view, and its place. */
type Source = {
  file: string
  text: string
  tokens: CsToken[]
  /** The declared namespace; '' for a file that declares none (it may then declare no type). */
  namespace: string
  /** The offset after `namespace X;`: directives before it are read from the global namespace. */
  body: number
  /** Null where the file's place is a violation already. */
  place: Place | null
  /** The types declared at the top of the file: members of its namespace. */
  types: string[]
  /** For G2: the file's component and layer; null outside a component's layers and face. */
  tier: Tier | null
}

/** The namespaces the files declare (with every prefix, which C# declares with them) and their types. */
type Names = { known: Set<string>; types: Map<string, Set<string>> }

/** Where a file sits for G2: its component (catalogue's is catalogue) and layer, or null for the face. */
type Tier = { component: string; layer: string | null }

/** Each edge with the file and line of its first occurrence. */
type Found = Map<string, { file: string; line: number }>

type Reader = { tokens: readonly CsToken[]; text: string; at: number }

function violationAt(source: { file: string; text: string }, offset: number, rule: string, message: string): DotnetViolation {
  return { rule, file: source.file, line: lineAt(source.text, offset), message }
}

function isIdentifier(token: CsToken | undefined): token is CsToken {
  return token !== undefined && IDENTIFIER.test(token.value)
}

/** Take the exact token values in order; false, and nothing taken, when they are not next. */
function take(reader: Reader, ...values: string[]): boolean {
  if (values.some((value, index) => reader.tokens[reader.at + index]?.value !== value)) return false
  reader.at += values.length
  return true
}

/**
 * The text of the plain string literal ("..." with only \" and \\ escapes) whose quote is at `offset` in
 * the raw text, or null for anything else: a verbatim, raw, interpolated or character literal, a number.
 */
export function plainString(text: string, offset: number): string | null {
  if (text[offset] !== '"' || text.startsWith('"""', offset)) return null
  let value = ''
  for (let index = offset + 1; index < text.length; index += 1) {
    const char = text.charAt(index)
    if (char === '"') return value
    if (char === '\n') return null
    if (char === '\\') {
      const escaped = text.charAt(index + 1)
      if (escaped !== '"' && escaped !== '\\') return null
      value += escaped
      index += 1
    } else {
      value += char
    }
  }
  return null
}

/** Take one plain string literal (a `0` in the code view, a `"` in the raw text). */
function takeString(reader: Reader): { value: string; offset: number } | null {
  const token = reader.tokens[reader.at]
  if (token === undefined || token.value !== '0') return null
  const value = plainString(reader.text, token.offset)
  if (value === null) return null
  reader.at += 1
  return { value, offset: token.offset }
}

/** Take `{ item, item, ... }`, a trailing comma allowed; false when the list is not that shape. */
function takeList(reader: Reader, item: () => boolean): boolean {
  if (!take(reader, '{')) return false
  while (!take(reader, '}')) {
    if (!item()) return false
    if (!take(reader, ',') && reader.tokens[reader.at]?.value !== '}') return false
  }
  return true
}

/** Take `new string[] { "a", "b" }` and return its literals, or null when it is anything else. */
function takeStrings(reader: Reader): Array<{ value: string; offset: number }> | null {
  const values: Array<{ value: string; offset: number }> = []
  const ok = take(reader, 'new', 'string', '[', ']') && takeList(reader, () => {
    const literal = takeString(reader)
    if (literal !== null) values.push(literal)
    return literal !== null
  })
  return ok ? values : null
}

/** The dotted name `A.B.C` starting at `index`, as its segments; empty when no identifier is there. */
function dottedName(tokens: readonly CsToken[], index: number): string[] {
  const segments: string[] = []
  for (let at = index; ; at += 2) {
    const token = tokens[at]
    if (!isIdentifier(token)) return segments
    segments.push(token.value)
    if (tokens[at + 1]?.value !== '.') return segments
  }
}

/** Every file under `root` whose name ends with `extension`, relative to it with "/" separators, sorted. */
export function filesUnder(root: string, extension: string): string[] {
  return readdirSync(root, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(extension))
    .map((entry) => relativeName(path.join(entry.parentPath, entry.name), root))
    .sort()
}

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

/**
 * The name the type declaration whose keyword is at `index` declares; null for a constraint
 * (`where T : class`), undefined when this check cannot read it.
 */
function declaredName(tokens: readonly CsToken[], index: number): string | null | undefined {
  const keyword = elementAt(tokens, index).value
  const previous = tokens[index - 1]?.value
  if ((keyword === 'class' || keyword === 'struct') && (previous === ':' || previous === ',')) return null
  if (keyword === 'delegate') {
    // `delegate R Name<T>(...)`: the name is the last identifier before the parameters, outside type arguments.
    let angle = 0
    let name: string | undefined
    for (let at = index + 1; at < tokens.length; at += 1) {
      const token = elementAt(tokens, at)
      if (token.value === '<') angle += 1
      else if (token.value === '>') angle -= 1
      else if (token.value === '(') return name
      else if (angle === 0 && isIdentifier(token)) name = token.value
    }
    return undefined
  }
  const after = tokens[index + 1]
  const named = keyword === 'record' && (after?.value === 'class' || after?.value === 'struct') ? tokens[index + 2] : after
  return isIdentifier(named) ? named.value : undefined
}

/** Read one file: its namespace (exactly one, file-scoped, matching its place) and its top-level types. */
function readSource(srcDir: string, file: string, violations: DotnetViolation[]): Source {
  const text = readFileSync(path.join(srcDir, file), 'utf8')
  // As checkCSharpPlacement (security review S18): @Name is the name Name.
  const tokens = csTokens(codeView(text).replace(/@(?=[A-Za-z_])/g, ' '))
  const report = (offset: number, message: string): void => {
    violations.push(violationAt({ file, text }, offset, 'CS-layout', message))
  }
  const types: string[] = []

  let depth = 0
  tokens.forEach((token, index) => {
    if (token.value === '{' || token.value === '(' || token.value === '[') depth += 1
    else if (token.value === '}' || token.value === ')' || token.value === ']') depth -= 1
    // Only a type at the top of the file is a member of its namespace, visible from a child namespace.
    else if (depth === 0 && TYPE_KEYWORDS.has(token.value)) {
      const name = declaredName(tokens, index)
      if (name === undefined) report(token.offset, `a ${token.value} declaration this check cannot read`)
      else if (name !== null) types.push(name)
    }
  })

  const declarations = tokens.flatMap((token, index) => (token.value === 'namespace' ? [index] : []))
  let namespace = ''
  let body = 0
  for (const index of declarations) {
    const segments = dottedName(tokens, index + 1)
    const end = tokens[index + 2 * segments.length]
    if (segments.length === 0 || end?.value !== ';') {
      report(elementAt(tokens, index).offset, 'a namespace must be file-scoped: namespace Library.X;')
    } else if (index === declarations[0]) {
      namespace = segments.join('.')
      body = end.offset
    }
  }
  if (declarations.length > 1) {
    report(elementAt(tokens, elementAt(declarations, 1)).offset, 'a file declares exactly one namespace')
  }
  // A file without a namespace is in the global one; it may hold assembly attributes (TestAccess.cs, D38),
  // never a type, which no rule here could place.
  if (declarations.length === 0 && types.length > 0) report(0, 'a file that declares a type declares its namespace')

  const found = tierOf(file)
  const tier = found !== null && 'problem' in found ? null : found
  if (found !== null && 'problem' in found) report(0, found.problem)

  const place = placeOf(file)
  if ('problem' in place) {
    report(0, place.problem)
    return { file, text, tokens, namespace, body, place: null, types, tier }
  }
  // '' here is a namespace already refused above, or none in a file without types.
  if (namespace !== '' && namespace !== place.namespace) {
    report(body, `namespace ${namespace} does not match the file's place: ${file} is in namespace ${place.namespace}`)
  }
  return { file, text, tokens, namespace, body, place: { module: place.module, component: place.component }, types, tier }
}

/** The namespaces a name is looked up in from `context`, innermost first, the global one ('') last. */
function enclosing(context: string): string[] {
  const parts = context === '' ? [] : context.split('.')
  const scopes: string[] = []
  for (let length = parts.length; length >= 0; length -= 1) scopes.push(parts.slice(0, length).join('.'))
  return scopes
}

/**
 * A resolved name: its namespace, the type of ours it names (null when it names only a namespace), and
 * whether the name goes on past that type (`T.Member`), which uses the type as a value.
 */
type Resolved = { namespace: string; type: string | null; member: boolean }

/**
 * The type of `scope` a name segment names: itself, or, as C# reads an attribute (`[Mapped]` is
 * MappedAttribute, #94 review Y2), the name with `Attribute` added. Undefined when neither is a type.
 */
function typeNamed(names: Names, scope: string, segment: string): string | undefined {
  const types = names.types.get(scope)
  if (types?.has(segment) === true) return segment
  return types?.has(`${segment}Attribute`) === true ? `${segment}Attribute` : undefined
}

/**
 * Resolve a dotted name as C# does from `context`: in each enclosing namespace, innermost first, a type of
 * that namespace named like the first segment is a reference to it; a child namespace of that name is
 * followed as far as known namespaces go, and the segment after it must then be one of its types. A single
 * segment is a namespace only in a using directive. Null for a name outside the projects (System, locals).
 */
function resolve(
  segments: readonly string[],
  context: string,
  namespaceAllowed: boolean,
  names: Names,
): Resolved | { unknown: string } | null {
  const first = elementAt(segments, 0)
  for (const scope of enclosing(context)) {
    const type = typeNamed(names, scope, first)
    if (type !== undefined) return { namespace: scope, type, member: segments.length > 1 }
    let namespace = scope === '' ? first : `${scope}.${first}`
    if (!namespaceAllowed || !names.known.has(namespace)) continue
    let index = 1
    while (index < segments.length && names.known.has(`${namespace}.${elementAt(segments, index)}`)) {
      namespace = `${namespace}.${elementAt(segments, index)}`
      index += 1
    }
    const next = segments[index]
    if (next === undefined) return { namespace, type: null, member: false }
    const named = typeNamed(names, namespace, next)
    if (named === undefined) return { unknown: `${namespace}.${next}` }
    return { namespace, type: named, member: index + 1 < segments.length }
  }
  return null
}

/** Is the name at `index` the target of a using directive (`using N;`, `using static N.T;`, `using A = N;`)? */
function isUsingTarget(tokens: readonly CsToken[], index: number): boolean {
  const previous = tokens[index - 1]?.value
  if (previous === 'using') return true
  if (previous === 'static') return tokens[index - 2]?.value === 'using'
  return previous === '=' && isIdentifier(tokens[index - 2]) && tokens[index - 3]?.value === 'using'
}

/**
 * Visit each dotted name C# looks up in one file: its segments, its first token, the namespace it is looked
 * up from, and whether it is a using directive's target.
 */
function eachName(source: Source, visit: (segments: string[], token: CsToken, context: string, directive: boolean, index: number) => void): void {
  let depth = 0
  source.tokens.forEach((token, index) => {
    if (token.value === '{') depth += 1
    else if (token.value === '}') depth -= 1
    const previous = source.tokens[index - 1]?.value
    // A member access (`a.B`, `a?.B`) and the declared namespace's own name are not references.
    if (!isIdentifier(token) || previous === '.' || previous === '?.' || previous === 'namespace') return
    let context = token.offset < source.body ? '' : source.namespace
    if (previous === '::') {
      // `global::N` is looked up in the global namespace; any other alias was resolved where it was declared.
      if (source.tokens[index - 2]?.value !== 'global') return
      context = ''
    }
    visit(dottedName(source.tokens, index), token, context, depth === 0 && isUsingTarget(source.tokens, index), index)
  })
}

/** One reference: what it resolves to, where, and whether it uses the type as a value. */
type Reference = Resolved & { offset: number; value: boolean }

/**
 * Every name of ours one file references, with its offset: using directives, qualified names, ancestor types
 * and, for G2, the types of its own namespace.
 */
function references(source: Source, names: Names, violations: DotnetViolation[]): Reference[] {
  const found: Reference[] = []
  eachName(source, (segments, token, context, directive, index) => {
    const resolved = resolve(segments, context, segments.length > 1 || directive, names)
    if (resolved === null) return
    if ('unknown' in resolved) {
      // A name outside Library (a namespace declared in a wrongly placed file) is that file's violation.
      if (resolved.unknown.startsWith('Library.')) {
        violations.push(violationAt(source, token.offset, 'CS-unknown-name', `unknown namespace or type: ${resolved.unknown}`))
      }
      return
    }
    // `new T(...)` and `T.Member` use the type as a value; anything else names it as a type.
    found.push({ ...resolved, offset: token.offset, value: resolved.member || source.tokens[index - 1]?.value === 'new' })
  })
  return found
}

/**
 * Is a System name inside the allow-list? A plain `using N;` must import one of the allowed namespaces
 * exactly. Any other name (a qualified name in code, `using static`, a using alias) may be `System.<Type>`
 * (two segments: System's own types such as Math or String) or must continue one of the other allowed
 * namespaces; `System.IO.File`, `System.Formats.Tar.TarFile` and `using X = System.Xml.Linq.XDocument;` fail.
 */
function allowedSystemName(source: Source, token: CsToken, segments: readonly string[], directive: boolean): boolean {
  const joined = segments.join('.')
  const index = source.tokens.indexOf(token)
  // `using global::System.Xml;` is a plain using too.
  const global = source.tokens[index - 1]?.value === '::' && source.tokens[index - 2]?.value === 'global'
  const keyword = source.tokens[index - (global ? 3 : 1)]?.value
  if ((directive || global) && keyword === 'using') return ALLOWED_NAMESPACES.includes(joined)
  // #94 confirm-3: an alias of any System name (`using IO = System.IO;`, then `IO.File`) hides what follows
  // it, so a file under this rule may not alias System at all; it writes the allowed using instead.
  const shift = global ? 2 : 0
  const alias = source.tokens[index - 1 - shift]?.value === '=' && source.tokens[index - 3 - shift]?.value === 'using'
  if (alias) return false
  if (segments.length <= 2) return true
  return ALLOWED_NAMESPACES.some((space) => space !== 'System' && joined.startsWith(`${space}.`))
}

/**
 * Is a name outside the namespaces a file may name: a Microsoft or SQLitePCL name not inside one of
 * `microsoft`, or a System name allowedSystemName refuses?
 */
function refusedNamespace(source: Source, token: CsToken, segments: readonly string[], directive: boolean, microsoft: readonly string[]): boolean {
  const joined = segments.join('.')
  if (REFUSED_ROOTS.has(elementAt(segments, 0))) return !microsoft.some((space) => joined === space || joined.startsWith(`${space}.`))
  return segments[0] === 'System' && !allowedSystemName(source, token, segments, directive)
}

/**
 * The names of one C# test file outside the namespaces G2's built-in rule allows, read as that rule reads
 * them (a using of an allowed namespace only, a System name inside one, no alias of System), with the
 * Microsoft namespaces in `microsoft` allowed too: the C# test rule's half that this file already knows
 * how to read (dotnet-tests.ts).
 */
export function outsideNamespaces(file: string, text: string, microsoft: readonly string[]): Array<{ offset: number; name: string }> {
  // As readSource: @Name is the name Name. A test file's namespace does not matter here.
  const tokens = csTokens(codeView(text).replace(/@(?=[A-Za-z_])/g, ' '))
  const source: Source = { file, text, tokens, namespace: '', body: 0, place: null, types: [], tier: null }
  const found: Array<{ offset: number; name: string }> = []
  eachName(source, (segments, token, _context, directive) => {
    if (refusedNamespace(source, token, segments, directive, microsoft)) found.push({ offset: token.offset, name: segments.join('.') })
  })
  return found
}

/**
 * G2's built-in rule for a C# file of one role (a layer, a face, the lending root or main; #94 review Y5, as
 * Node's builtinViolation covers every role): no System name outside ALLOWED_NAMESPACES, no Microsoft name,
 * no built-in type that reaches the file system, the network, processes, the console or randomness, and no
 * new Guid (#94 review Y3: any NewGuid or CreateVersion* token, and a using static or alias of System.Guid).
 * Such code reaches those through a port (Clock, IdGenerator, the module's capability). D50: Main.cs may name
 * File, Directory and Path, also as System.IO.<Type> in code.
 */
function builtinViolations(source: Source, role: string, violations: DotnetViolation[]): void {
  const report = (offset: number, name: string): void => {
    violations.push(violationAt(source, offset, 'CS-builtin', `built-in not allowed in ${role}: ${name} (use a port: Clock, IdGenerator, the module's capability)`))
  }
  const fileTypes = source.file === MAIN_FILE ? MAIN_FILE_TYPES : NO_FILE_TYPES
  eachName(source, (segments, token, _context, directive) => {
    const joined = segments.join('.')
    const rest = segments[0] === 'System' ? segments.slice(1) : segments
    // D50: System.IO.File (Directory, Path) in Main.cs's code, never in a using directive or alias.
    const mainType = !directive && rest[0] === 'IO' && segments[0] === 'System' && fileTypes.has(rest[1] ?? '')
    const refused = !mainType && refusedNamespace(source, token, segments, directive, [])
    if (refused || (directive && joined === 'System.Guid')) report(token.offset, joined)
    else if (rest[0] !== undefined && BUILTIN_TYPES.has(rest[0]) && !fileTypes.has(rest[0])) report(token.offset, rest[0])
  })
  for (const token of source.tokens) {
    if (token.value === 'NewGuid' || token.value.startsWith('CreateVersion')) report(token.offset, `Guid.${token.value}`)
  }
}

/** The module whose factory the file is, or undefined for any other file. */
function factoryModule(file: string): string | undefined {
  const factory = FACTORY.exec(file)
  return factory === null ? undefined : PROJECT_MODULES.get(`Library.${group(factory, 1)}`)
}

/** The role G2's built-in rule reads a file as, or null for Commons, the factories and TestAccess.cs. */
// J07-4 lead review F1: Commons and the module factories have no built-in role (they hold the SQLite driver and
// the thread check), but no file outside Library/Main.cs names a file or network type (D50), so the flow log
// writer cannot move into Commons where no other rule sees it. Any segment of a name counts (`System.IO.File`,
// an alias's target): a detector, not a proof (D37).
const UNROLED_REFUSED: ReadonlySet<string> = new Set([...FILE_TYPES, ...NETWORK_TYPES])

/** D50 for a C# file with no built-in role: no file or network type, by any segment of a name. */
function unroledViolations(source: Source, violations: DotnetViolation[]): void {
  eachName(source, (segments, token) => {
    const name = segments.find((segment) => UNROLED_REFUSED.has(segment))
    if (name !== undefined) {
      violations.push(violationAt(source, token.offset, 'CS-file-types', `file or network type outside Library/Main.cs: ${name} (D50)`))
    }
  })
}

function builtinRole(source: Source): string | null {
  if (source.tier !== null) return source.tier.layer ?? 'face'
  if (source.file === ROOT_FILE) return 'root'
  return source.file.startsWith('Library/') ? 'main' : null
}

/**
 * G2 for C#: a reference from a layer file to a type another layer of its component declares must be an edge
 * of the layers contract, and a layer may not reach its own component's face, as a Node layer may not import
 * its own index.ts. Each finding once per file, at its first use.
 */
function layerViolations(
  source: Source,
  tier: Tier & { layer: string },
  found: readonly Reference[],
  types: { layers: ReadonlyMap<string, Tier>; factories: ReadonlyMap<string, string> },
  layerEdges: ReadonlySet<string>,
  violations: DotnetViolation[],
): void {
  const reported = new Set<string>()
  for (const reference of found) {
    if (reference.type === null) continue
    const key = `${reference.namespace}.${reference.type}`
    const target = types.layers.get(key)
    let message: string | null = null
    // #94 review Y1, Node's G1: a module's database.ts is imported only by its face, or as a type by its
    // infrastructure. In C# a type use is the factory type named as such; `new T` and `T.Member` are values.
    if (types.factories.get(key) === source.place?.module && (tier.layer !== 'infrastructure' || reference.value)) {
      message = `layer names its module's factory: ${reference.type} (Node: database.ts only from its module face, or as a type from infrastructure)`
    } else if (target === undefined || target.component !== tier.component || target.layer === tier.layer) {
      continue
    } else if (target.layer === null) {
      message = `layer references its own component's face: ${reference.type} (${tier.component})`
    } else if (!layerEdges.has(`${tier.layer} --> ${target.layer}`)) {
      message = `layer reference not in layers: ${tier.layer} -> ${target.layer} (${tier.component})`
    }
    if (message === null || reported.has(message)) continue
    reported.add(message)
    violations.push(violationAt(source, reference.offset, 'CS-layer-edge', message))
  }
}

function record(found: Found, edge: string, source: Source, offset: number): void {
  if (!found.has(edge)) found.set(edge, { file: source.file, line: lineAt(source.text, offset) })
}

/**
 * Each manifest construction in a file, `new Manifest(` or `new Library.Commons.Manifest(` (any dotted
 * prefix, with or without `global::`): the offset of its `new` and the index after its `(`.
 */
function manifestConstructions(tokens: readonly CsToken[]): Array<{ offset: number; start: number }> {
  return tokens.flatMap((token, index) => {
    if (token.value !== 'new') return []
    // P9-6 confirm C3: `new global::Library.Commons.Manifest(` names the same type.
    const first = tokens[index + 1]?.value === 'global' && tokens[index + 2]?.value === '::' ? index + 3 : index + 1
    const name = dottedName(tokens, first)
    const open = first + 2 * name.length - 1
    return name[name.length - 1] === 'Manifest' && tokens[open]?.value === '(' ? [{ offset: token.offset, start: open + 1 }] : []
  })
}

/** Does the with-expression initialiser whose `{` is at `open` set a member of Manifest? */
function setsManifest(tokens: readonly CsToken[], open: number): boolean {
  let depth = 0
  for (let at = open; at < tokens.length; at += 1) {
    const value = elementAt(tokens, at).value
    if (value === '{' || value === '(' || value === '[') depth += 1
    else if (value === '}' || value === ')' || value === ']') depth -= 1
    if (depth === 0) return false
    if (depth === 1 && MANIFEST_MEMBERS.has(value) && tokens[at + 1]?.value === '=') return true
  }
  return false
}

/**
 * C# forms that reach code without a name this check can see, refused outright (P9-6 review R1, R3, R4).
 * None is in apps/dotnet today; Commons, which defines Manifest and Result, may build its own records.
 */
function refusedForms(source: Source, violations: DotnetViolation[]): void {
  const commons = source.file.startsWith('Library.Commons/')
  const manifest = MANIFEST_FILES.includes(source.file)
  source.tokens.forEach((token, index) => {
    const previous = source.tokens[index - 1]?.value
    const next = source.tokens[index + 1]
    let message: string | null = null
    if (token.value === 'global' && next?.value === 'using') {
      message = 'global using applies to every file of the project; write a using in each file (P9-6 review R1)'
    } else if (NATIVE_WORDS.has(token.value)) {
      message = `${token.value}: P/Invoke (DllImport, LibraryImport, extern, System.Runtime.InteropServices) runs native code no gate reads (#94 review Y4)`
    } else if ((token.value === 'this' && previous === '(' && isIdentifier(next) && !NOT_A_TYPE.has(next.value))
      || (token.value === 'extension' && previous !== '.' && (next?.value === '(' || next?.value === '<'))) {
      message = 'an extension method reaches its namespace\'s callers without a name the extractor can see (P9-6 review R3)'
    } else if (!commons && token.value === 'new' && next?.value === '(') {
      message = 'target-typed new(...): name the type, so a manifest cannot be built where the events check does not read it (P9-6 review R4)'
    } else if (token.value === 'with' && next?.value === '{' && (manifest || (!commons && setsManifest(source.tokens, index + 1)))) {
      message = 'a with-expression on a manifest builds one the events check cannot read (P9-6 review R4)'
    }
    if (message !== null) violations.push(violationAt(source, token.offset, 'CS-refused-form', message))
  })
}

/**
 * The event edges of one manifest, read from its literal: `new Manifest(publishes, handles)`, each a
 * `new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal)` with an optional initialiser of
 * `["<component>"] = new string[] { "<Event>", ... }` or `= Array.Empty<string>()`. Anything else fails
 * closed: the offset where the literal stops being one this check can read.
 */
function manifestEdges(source: Source, start: number): Array<{ edge: string; offset: number }> | { offset: number } {
  const reader: Reader = { tokens: source.tokens, text: source.text, at: start }
  const edges: Array<{ edge: string; offset: number }> = []
  const dictionary = (role: 'publishes' | 'handles'): boolean => {
    if (!take(reader, ...DICTIONARY)) return false
    if (reader.tokens[reader.at]?.value !== '{') return true
    return takeList(reader, () => {
      const component = take(reader, '[') ? takeString(reader) : null
      if (component === null || !take(reader, ']', '=')) return false
      const events = take(reader, 'Array', '.', 'Empty', '<', 'string', '>', '(', ')') ? [] : takeStrings(reader)
      for (const event of events ?? []) {
        const edge = role === 'publishes' ? `${component.value} --> ${event.value}` : `${event.value} --> ${component.value}`
        edges.push({ edge, offset: event.offset })
      }
      return events !== null
    })
  }
  // The `;` after the call: an object initialiser there (`{ Publishes = ... }`) would replace the literal.
  if (dictionary('publishes') && take(reader, ',') && dictionary('handles') && take(reader, ')', ';')) return edges
  return { offset: reader.tokens[reader.at]?.offset ?? source.text.length }
}

/** G4's owner maps, from the data contract: each owner's tables, and each table's owner. */
type SqlOwners = { owned: Map<string, Set<string>>; tableOwner: Map<string, string> }

/** Add each table one factory literal creates (CREATE [TEMP|VIRTUAL] TABLE), at the literal's offset. */
function createdTables(literal: string, offset: number, created: Map<string, number>, report: (offset: number, message: string) => void): void {
  for (const match of literal.matchAll(CREATE_TABLE)) {
    const name = group(match, 1)
    if (!IDENTIFIER.test(name)) report(offset, `CREATE TABLE with a name this check cannot read: ${name}`)
    else if (!created.has(name.toLowerCase())) created.set(name.toLowerCase(), offset)
  }
}

/**
 * The table edges of one module's factory (`src/Library.<P>/<P>Database.cs`): each table of an owner list
 * (`CreateOwnerSql("<owner>", new string[] { "<table>", ... }, ...)`) is `owner --> table`, and each created
 * table in no owner list (the outbox, receipts, dead letters) is `<module> --> table`.
 */
function factoryEdges(source: Source, module: string, found: Found, sql: SqlOwners, violations: DotnetViolation[]): void {
  const report = (offset: number, message: string): void => {
    violations.push(violationAt(source, offset, 'CS-factory-sql', message))
  }
  // P9-6 review R2: codeView writes a raw or verbatim literal as `0` too, and keeps an interpolated one's `$`,
  // so every string literal in a factory must be a plain "..." this check reads; none is skipped unread.
  const created = new Map<string, number>()
  for (const token of source.tokens) {
    const first = source.text[token.offset]
    if (token.value === '$' || (token.value === '0' && (first === '"' || first === '@'))) {
      const literal = token.value === '0' ? plainString(source.text, token.offset) : null
      if (literal === null) {
        report(token.offset, 'a factory string literal must be a plain "..." literal, so this check reads its SQL; a raw, verbatim or interpolated literal, or another escape, hides it (P9-6 review R2)')
        continue
      }
      createdTables(literal, token.offset, created, report)
    }
  }

  // P9-6 review R5, G4's factory half: each Exec and Prepare literal passes Node's static statement check,
  // with the module as owner, as checkData runs a database.ts statement.
  source.tokens.forEach((token, index) => {
    // P9-6 confirm C1: `database?.Exec(...)` calls it as surely as `database.Exec(...)`.
    const access = source.tokens[index - 1]?.value
    if ((token.value !== 'Exec' && token.value !== 'Prepare') || (access !== '.' && access !== '?.')) return
    const reader: Reader = { tokens: source.tokens, text: source.text, at: index + 1 }
    const statement = take(reader, '(') ? takeString(reader) : null
    if (statement === null || !take(reader, ')')) {
      // A literal that is not plain was reported above.
      const argument = source.tokens[index + 2]?.value
      if (argument !== '0' && argument !== '$') report(token.offset, `.${token.value}( in a factory takes one plain string literal`)
      return
    }
    const findings: Violation[] = []
    checkStatement(statement.value, module, source.file, lineAt(source.text, statement.offset), true, sql.owned, sql.tableOwner, findings)
    for (const finding of findings) violations.push({ rule: 'CS-factory-sql', file: finding.file, line: finding.line, message: `factory SQL: ${finding.message}` })
  })

  const listed = new Set<string>()
  source.tokens.forEach((token, index) => {
    if (token.value !== 'CreateOwnerSql' || source.tokens[index + 1]?.value !== '(') return
    const reader: Reader = { tokens: source.tokens, text: source.text, at: index + 2 }
    const owner = takeString(reader)
    const tables = owner !== null && take(reader, ',') ? takeStrings(reader) : null
    if (owner === null || tables === null || !take(reader, ',')) {
      report(token.offset, 'owner list is not literal: CreateOwnerSql("<owner>", new string[] { "<table>", ... }, ...)')
      return
    }
    for (const table of tables) {
      const name = table.value.toLowerCase()
      listed.add(name)
      if (created.has(name)) record(found, `${owner.value} --> ${name}`, source, table.offset)
      else report(table.offset, `owner list names a table never created: ${name}`)
    }
  })
  for (const [table, offset] of created) {
    if (!listed.has(table)) record(found, `${module} --> ${table}`, source, offset)
  }
}

/**
 * S-10, as apps/node/test/commons/tables.test.ts checks ALL_TABLES: Commons' Tables.All is exactly the data
 * contract's tables, so every factory checks against the diagram's list. A list this check cannot read fails.
 */
function tableListViolations(source: Source, designed: ReadonlySet<string>, violations: DotnetViolation[]): void {
  const start = source.tokens.findIndex((_, index) => TABLE_LIST.every((value, at) => source.tokens[index + at]?.value === value))
  const reader: Reader = { tokens: source.tokens, text: source.text, at: start + TABLE_LIST.length }
  const listed: Array<{ value: string; offset: number }> = []
  const literal = start >= 0 && takeList(reader, () => {
    const table = takeString(reader)
    if (table !== null) listed.push(table)
    return table !== null
  })
  if (!literal) {
    violations.push(violationAt(source, 0, 'CS-table-list', 'Tables.All is not a literal list: All { get; } = new[] { "<table>", ... }'))
    return
  }
  const names = new Set(listed.map((table) => table.value))
  for (const table of listed) {
    if (!designed.has(table.value)) violations.push(violationAt(source, table.offset, 'CS-table-list', `Tables.All lists a table not in data: ${table.value}`))
  }
  for (const table of [...designed].sort()) {
    if (!names.has(table)) violations.push(violationAt(source, 0, 'CS-table-list', `Tables.All lacks a table of data: ${table}`))
  }
}

/** Compare one diagram's edges with the code's; every edge the diagram lacks is a violation at its first use. */
function judge(designed: Set<string>, found: Found, rule: string, label: string, violations: DotnetViolation[]): Comparison {
  const comparison = compare(designed, new Set(found.keys()))
  for (const edge of comparison.notDesigned) {
    const at = found.get(edge)
    if (at !== undefined) violations.push({ rule, ...at, message: `${label}: ${edge}` })
  }
  return comparison
}

/** Extract the C# tree's edges at `srcDir` (apps/dotnet/src) and compare them with the contracts. */
export function extractDotnet(srcDir: string, contractsDir: string): DotnetResult {
  const contracts = loadContracts(contractsDir)
  const violations: DotnetViolation[] = []
  const modules: Found = new Map()
  const components: Found = new Map()
  const events: Found = new Map()
  const data: Found = new Map()

  if (existsSync(srcDir)) {
    for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
      if (entry.isDirectory() && !PROJECT_MODULES.has(entry.name)) {
        violations.push({ rule: 'CS-layout', file: entry.name, line: 1, message: `unknown project (projects: ${[...PROJECT_MODULES.keys()].join(', ')})` })
      }
    }

    const sources = filesUnder(srcDir, '.cs')
      // A file in an unknown project directory is reported once, with its directory.
      .filter((file) => !file.includes('/') || PROJECT_MODULES.has(elementAt(file.split('/'), 0)))
      .map((file) => readSource(srcDir, file, violations))
    const names: Names = { known: new Set(), types: new Map() }
    for (const source of sources) {
      const declared = names.types.get(source.namespace) ?? new Set<string>()
      for (const type of source.types) declared.add(type)
      names.types.set(source.namespace, declared)
      const parts = source.namespace === '' ? [] : source.namespace.split('.')
      for (let length = 1; length <= parts.length; length += 1) names.known.add(parts.slice(0, length).join('.'))
    }

    // G2: which component and layer declares each type of a component's layers or face.
    const layerTypes = new Map<string, Tier>()
    for (const source of sources) {
      if (source.tier === null) continue
      for (const type of source.types) {
        const key = `${source.namespace}.${type}`
        const known = layerTypes.get(key)
        if (known !== undefined && known.layer !== source.tier.layer) {
          violations.push({ rule: 'CS-layer-edge', file: source.file, line: 1, message: `type ${type} is declared in two layers (${known.layer ?? 'face'}, ${source.tier.layer ?? 'face'})` })
        }
        layerTypes.set(key, source.tier)
      }
    }
    const layerEdges = contractEdges(contracts, 'layers')
    // #94 review Y1: each module's factory type (CatalogueDatabase, LendingDatabase), by its module.
    const factories = new Map<string, string>()
    for (const source of sources) {
      const module = factoryModule(source.file)
      if (module === undefined) continue
      for (const type of source.types) factories.set(`${source.namespace}.${type}`, module)
    }

    // The same maps checkData builds from designedTables, for the factory statements.
    const tableOwner = new Map(designedTables(contracts).map(({ owner, table }): [string, string] => [table, owner]))
    const owned = new Map<string, Set<string>>()
    for (const [table, owner] of tableOwner) owned.set(owner, (owned.get(owner) ?? new Set<string>()).add(table))

    for (const source of sources) {
      refusedForms(source, violations)
      const from = source.place
      const found = references(source, names, violations)
      const tier = source.tier
      if (tier !== null && tier.layer !== null) {
        const layered = { component: tier.component, layer: tier.layer }
        layerViolations(source, layered, found, { layers: layerTypes, factories }, layerEdges, violations)
      }
      const role = builtinRole(source)
      if (role !== null) builtinViolations(source, role, violations)
      else unroledViolations(source, violations)
      // A name of the file's own namespace is no module or component reference.
      for (const reference of found.filter((each) => each.namespace !== source.namespace)) {
        const to = namespacePlace(reference.namespace)
        if (from === null || to === null) continue
        const edges = placeEdges(from, to)
        if (edges.module !== null) record(modules, edges.module, source, reference.offset)
        const allowed = source.file === ROOT_FILE && edges.component !== null && ROOT_ALLOWANCE.has(edges.component)
        if (edges.component !== null && !allowed) record(components, edges.component, source, reference.offset)
      }

      const constructions = manifestConstructions(source.tokens)
      const manifest = MANIFEST_FILES.includes(source.file)
      const extra = manifest ? constructions.slice(1) : constructions
      for (const construction of extra) {
        violations.push(violationAt(source, construction.offset, 'CS-manifest-literal', manifest
          ? 'manifest is not literal: one new Manifest(...) per manifest file'
          : 'new Manifest(...) outside the module manifests (CatalogueModule.cs, LendingModule.cs)'))
      }
      if (manifest) {
        const first = constructions[0]
        const edges = first === undefined ? { offset: 0 } : manifestEdges(source, first.start)
        if ('offset' in edges) {
          violations.push(violationAt(source, edges.offset, 'CS-manifest-literal', 'manifest is not literal: new Manifest(<publishes>, <handles>) with literal dictionaries'))
        } else {
          for (const event of edges) record(events, event.edge, source, event.offset)
        }
      }

      const module = factoryModule(source.file)
      if (module !== undefined) factoryEdges(source, module, data, { owned, tableOwner }, violations)
    }

    const tableList = sources.find((source) => source.file === TABLE_LIST_FILE)
    const designed = new Set(designedTables(contracts).map(({ table }) => table))
    if (tableList === undefined) violations.push({ rule: 'CS-table-list', file: TABLE_LIST_FILE, line: 1, message: 'Tables.All is missing (S-10)' })
    else tableListViolations(tableList, designed, violations)
  }

  const designedData = new Set(designedTables(contracts).map(({ owner, table }) => `${owner} --> ${table}`))
  const result: DotnetResult = {
    modules: judge(contractEdges(contracts, 'modules'), modules, 'CS-module-edge', 'module edge not in modules', violations),
    components: judge(
      contractEdges(contracts, 'lending-components'), components, 'CS-component-edge', 'component edge not in lending-components', violations,
    ),
    events: judge(contractEdges(contracts, 'events'), events, 'CS-event-edge', 'event edge not in events', violations),
    data: judge(designedData, data, 'CS-data-edge', 'table not in data', violations),
    violations,
  }
  violations.sort((left, right) => (left.file === right.file ? left.line - right.line : left.file < right.file ? -1 : 1))
  return result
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
