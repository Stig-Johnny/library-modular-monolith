import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { elementAt, group } from '../checked.ts'
import { loadContracts, type Contract } from '../contracts.ts'
import { codeView, csTokens, lineAt, type CsToken } from './dotnet-code.ts'
import { filesUnder } from './source-files.ts'
import { publisherProblem } from './publisher-owner.ts'
export { filesUnder } from './source-files.ts'
import type { Violation } from '../gate.ts'
import type { LibraryConfig } from './config.ts'
import { configuredDotnetLayout, type DotnetLayout } from './dotnet-layout.ts'
import { configuredOwnership } from './sql-ownership.ts'
import { compare, contractEdges, summaryLine, type Comparison, type Place } from './model-format.ts'

/** A finding in a C# file; `file` is relative to src/, `rule` the id in tools/verify/rules.ts (D52). */
export type DotnetViolation = { rule: string; file: string; line: number; message: string }

export type DotnetResult = {
  modules: Comparison
  components: Comparison
  events: Comparison
  data: Comparison
  violations: DotnetViolation[]
}

export type DotnetExtractionPolicy = {
  layout: DotnetLayout
  contracts: { modules: string; layers: string; events: string; data: string }
  publishers: LibraryConfig['publishers']
  namespaces: readonly string[]
  systemTypes: boolean
  webJson(tier: Tier | null): boolean
  fileTypes(file: string): ReadonlySet<string>
  manifestType: string
  manifestArgs: string
  isManifest(word: string | undefined): boolean
  isManifestMember(word: string): boolean
  isStatement(word: string): boolean
  isOwnerMethod(word: string): boolean
  ownerMethod: string
  tableTitle: string
  tableProperty: string
  tablePattern: readonly string[]
  factoryTypeLayer: string
  portNames: string
  designedTables(contracts: Contract[]): Array<{ owner: string; table: string }>
  checkStatement(text: string, owner: string, file: string, line: number, factory: boolean,
    owned: Map<string, Set<string>>, tableOwner: Map<string, string>, violations: Violation[]): void
}

export type DotnetDiagrams = { diagrams: Array<{ name: string; comparison: Comparison }>; violations: DotnetViolation[] }

const REFUSED_ROOTS: ReadonlySet<string> = new Set(['Microsoft', 'SQLitePCL'])
// ImplicitUsings makes System.IO, System.Net.Http and System.Threading visible in every file without a name
// the allow-list could see, so their types that reach the outside are refused by name.
// Grouped by what each reaches (#94 review Y10 and confirm-3 added to them). The C# test rule
// (dotnet-tests.ts) refuses the same file types.
export const FILE_TYPES = ['File', 'Directory', 'Path', 'FileInfo', 'DirectoryInfo', 'FileStream', 'Stream', 'StreamReader',
  'StreamWriter', 'TextReader', 'TextWriter', 'FileSystemWatcher', 'DriveInfo']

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

const TYPE_KEYWORDS = new Set(['class', 'struct', 'interface', 'enum', 'record', 'delegate'])

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/

const DICTIONARY = ['new', 'Dictionary', '<', 'string', ',', 'IReadOnlyList', '<', 'string', '>', '>', '(',
  'StringComparer', '.', 'Ordinal', ')']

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
  types: { name: string; public: boolean }[]
  /** For G2: the file's component and layer; null outside a component's layers and face. */
  tier: Tier | null
}

/** The namespaces the files declare (with every prefix, which C# declares with them) and their types. */
type Names = { known: Set<string>; types: Map<string, Set<string>> }

/** The component and layer for G2. A component face has a null layer. */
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

/** Reserve the configured member name. Only its declarations in the bus and literal requests are valid. */
function publisherRequests(policy: DotnetExtractionPolicy, source: Source, violations: DotnetViolation[]): void {
  let declared = false
  const { dotnetMember, dotnetBus, sites } = policy.publishers
  const tokens = source.tokens
  for (const [at, token] of tokens.entries()) {
    if (token.value !== dotnetMember) continue
    const arg = (offset: number) => tokens[at + offset]?.value
    if (source.file === dotnetBus && arg(1) === '(' && arg(2) === 'string' && arg(4) === ',' &&
        arg(5) === 'string' && arg(7) === ')' && (arg(8) === '{' || arg(8) === ';')) {
      declared = true
      continue
    }
    const direct = arg(-1) === '.' && arg(1) === '(' && arg(3) === ',' && arg(5) === ')'
    const literal = (offset: number) => direct && arg(offset) === '0'
      ? plainString(source.text, elementAt(tokens, at + offset).offset) : null
    const message = publisherProblem(sites.find(site => site.dotnetFile === source.file), literal(2), literal(4))
    if (message) violations.push(violationAt(source, token.offset, 'CS-publisher-owner', message))
  }
  if (source.file === dotnetBus && !declared) violations.push(violationAt(source, 0, 'CS-publisher-owner',
    'publisher factory declaration missing: ' + dotnetMember))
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
function readSource(layout: DotnetLayout, srcDir: string, file: string, violations: DotnetViolation[]): Source {
  const text = readFileSync(path.join(srcDir, file), 'utf8')
  // As checkCSharpPlacement (security review S18): @Name is the name Name.
  const tokens = csTokens(codeView(text).replace(/@(?=[A-Za-z_])/g, ' '))
  const report = (offset: number, message: string): void => {
    violations.push(violationAt({ file, text }, offset, 'CS-layout', message))
  }
  const types: Source['types'] = []

  let depth = 0
  tokens.forEach((token, index) => {
    if (token.value === '{' || token.value === '(' || token.value === '[') depth += 1
    else if (token.value === '}' || token.value === ')' || token.value === ']') depth -= 1
    // Only a type at the top of the file is a member of its namespace, visible from a child namespace.
    else if (depth === 0 && TYPE_KEYWORDS.has(token.value) && tokens[index - 1]?.value !== 'record') {
      const name = declaredName(tokens, index)
      if (name === undefined) report(token.offset, `a ${token.value} declaration this check cannot read`)
      else if (name !== null) {
        let start = index
        while (start > 0 && isIdentifier(tokens[start - 1])) start--
        types.push({ name, public: tokens.slice(start, index).some(modifier => modifier.value === 'public') })
      }
    }
  })

  const declarations = tokens.flatMap((token, index) => (token.value === 'namespace' ? [index] : []))
  let namespace = ''
  let body = 0
  for (const index of declarations) {
    const segments = dottedName(tokens, index + 1)
    const end = tokens[index + 2 * segments.length]
    if (segments.length === 0 || end?.value !== ';') {
      report(elementAt(tokens, index).offset, `a namespace must be file-scoped: namespace ${layout.namespaceExample};`)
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

  const found = layout.tierOf(file)
  const tier = found !== null && 'problem' in found ? null : found
  if (found !== null && 'problem' in found) report(0, found.problem)

  const place = layout.placeOf(file)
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

// A standalone argument to a method is a value. Type arguments, casts and type operators
// such as typeof(T) also use commas or parentheses, so identify the enclosing list.
function valueArgument(tokens: readonly CsToken[], index: number): boolean {
  if (!['(', ','].includes(tokens[index - 1]?.value ?? '') ||
      ![',', ')'].includes(tokens[index + 1]?.value ?? '')) return false
  let depth = 0
  let end = index + 1
  while (tokens[end] && !['>', ')', ']', '}', ';'].includes(elementAt(tokens, end).value)) end++
  // A comma inside a generic type list can precede this name. A comparison in an earlier
  // value argument has no closing type bracket before the surrounding call ends.
  const insideAngles = tokens[end]?.value === '>'
  for (let at = index - 1; at > 0; at--) {
    const word = elementAt(tokens, at).value
    if ([')', ']', '}'].includes(word)) depth++
    if (word === '<' && depth === 0 && insideAngles) return false
    if (!['(', '[', '{'].includes(word)) continue
    if (depth > 0) { depth--; continue }
    if (word !== '(') return false
    const caller = tokens[at - 1]
    if (['is', 'case', 'not', 'and', 'or'].includes(tokens[at - 2]?.value ?? '')) return false
    return caller?.value === '>' || (isIdentifier(caller) &&
      !['catch', 'typeof', 'sizeof', 'nameof', 'default', 'return', 'is', 'case', 'as', 'and', 'or', 'not'].includes(caller.value))
  }
  return false
}

function importedTypeUse(tokens: readonly CsToken[], index: number, type: string): boolean {
  const previous = tokens[index - 1]
  const next = tokens[index + 1]?.value ?? ''
  if (['new', 'as', 'is', 'case', 'not', 'or', 'and', 'operator'].includes(previous?.value ?? '')) return true
  // An ordinary method and an imported delegate may have the same name.
  if (next === '(') return type.endsWith('Attribute')
  // A property/parameter names a value after its type.
  if (isIdentifier(previous) && ['{', ';', ')', ',', '=', '=>'].includes(next)) return false
  if (previous?.value === '=>' && next === ';') return false
  return !valueArgument(tokens, index)
}

/**
 * Every name of ours one file references, with its offset: using directives, qualified names, ancestor types
 * and, for G2, the types of its own namespace.
 */
function references(layout: DotnetLayout, source: Source, names: Names, violations: DotnetViolation[]): Reference[] {
  const found: Reference[] = []
  const imports = new Set<string>()
  const aliases = new Map<string, string>()
  eachName(source, (segments, token, context, directive, index) => {
    const global = source.tokens[index - 1]?.value === '::' && source.tokens[index - 2]?.value === 'global'
    const start = global ? index - 2 : index
    const using = directive || (global && isUsingTarget(source.tokens, start))
    const first = elementAt(segments, 0)
    const alias = !using && !global ? aliases.get(first) : undefined
    let resolved = resolve(segments, context, segments.length > 1 || using, names)
    if (alias !== undefined) {
      const rest = source.tokens[index + 1]?.value === '::' ? dottedName(source.tokens, index + 2) : segments.slice(1)
      resolved = resolve([...alias.split('.'), ...rest], '', true, names)
    } else if (resolved === null && !using && !global) {
      for (const space of imports) {
        const type = typeNamed(names, space, first)
        if (type !== undefined && importedTypeUse(source.tokens, index, type)) {
          found.push({ namespace: space, type, member: segments.length > 1, offset: token.offset,
            value: segments.length > 1 || source.tokens[index - 1]?.value === 'new' })
        }
      }
    }
    if (resolved === null) return
    if ('unknown' in resolved) {
      // An unresolved name outside the configured projects belongs to the misplaced file's layout finding.
      if (layout.knownName(resolved.unknown)) {
        violations.push(violationAt(source, token.offset, 'CS-unknown-name', `unknown namespace or type: ${resolved.unknown}`))
      }
      return
    }
    if (using && resolved.type === null) {
      const keyword = source.tokens[start - 1]?.value
      if (keyword === 'using') imports.add(resolved.namespace)
      if (keyword === '=') aliases.set(elementAt(source.tokens, start - 2).value, resolved.namespace)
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
function allowedSystemName(policy: DotnetExtractionPolicy, source: Source, token: CsToken, segments: readonly string[], directive: boolean): boolean {
  const joined = segments.join('.')
  const index = source.tokens.indexOf(token)
  // `using global::System.Xml;` is a plain using too.
  const global = source.tokens[index - 1]?.value === '::' && source.tokens[index - 2]?.value === 'global'
  const keyword = source.tokens[index - (global ? 3 : 1)]?.value
  if ((directive || global) && keyword === 'using') {
    // The HTTP adapter decodes request bodies with the SDK's reviewed JSON reader.
    return policy.namespaces.includes(joined) || (joined === 'System.Text.Json' && policy.webJson(source.tier))
  }
  // #94 confirm-3: an alias of any System name (`using IO = System.IO;`, then `IO.File`) hides what follows
  // it, so a file under this rule may not alias System at all; it writes the allowed using instead.
  const shift = global ? 2 : 0
  const alias = source.tokens[index - 1 - shift]?.value === '=' && source.tokens[index - 3 - shift]?.value === 'using'
  if (alias) return false
  if (segments.length <= 2) return policy.systemTypes
  return policy.namespaces.some((space) => space !== 'System' && joined.startsWith(`${space}.`))
}

/**
 * Is a name outside the namespaces a file may name: a Microsoft or SQLitePCL name not inside one of
 * `microsoft`, or a System name allowedSystemName refuses?
 */
function refusedNamespace(policy: DotnetExtractionPolicy, source: Source, token: CsToken, segments: readonly string[], directive: boolean, microsoft: readonly string[]): boolean {
  const joined = segments.join('.')
  if (REFUSED_ROOTS.has(elementAt(segments, 0))) return !microsoft.some((space) => joined === space || joined.startsWith(`${space}.`))
  return segments[0] === 'System' && !allowedSystemName(policy, source, token, segments, directive)
}

/**
 * The names of one C# test file outside the namespaces G2's built-in rule allows, read as that rule reads
 * them (a using of an allowed namespace only, a System name inside one, no alias of System), with the
 * Microsoft namespaces in `microsoft` allowed too: the C# test rule's half that this file already knows
 * how to read (dotnet-tests.ts).
 */
export function readOutsideNamespaces(policy: DotnetExtractionPolicy, file: string, text: string, microsoft: readonly string[]): Array<{ offset: number; name: string }> {
  // As readSource: @Name is the name Name. A test file's namespace does not matter here.
  const tokens = csTokens(codeView(text).replace(/@(?=[A-Za-z_])/g, ' '))
  const source: Source = { file, text, tokens, namespace: '', body: 0, place: null, types: [], tier: null }
  const found: Array<{ offset: number; name: string }> = []
  eachName(source, (segments, token, _context, directive) => {
    if (refusedNamespace(policy, source, token, segments, directive, microsoft)) found.push({ offset: token.offset, name: segments.join('.') })
  })
  return found
}

/** Check the allowed namespaces and built-in types in each role (#94). D50 permits the reviewed file
 * types only inside the composition entry and never in a using directive or alias. */
function builtinViolations(policy: DotnetExtractionPolicy, source: Source, role: string, violations: DotnetViolation[]): void {
  const report = (offset: number, name: string): void => {
    violations.push(violationAt(source, offset, 'CS-builtin', `built-in not allowed in ${role}: ${name} (use a port: ${policy.portNames}, the module's capability)`))
  }
  const fileTypes = policy.fileTypes(source.file)
  eachName(source, (segments, token, _context, directive) => {
    const joined = segments.join('.')
    const rest = segments[0] === 'System' ? segments.slice(1) : segments
    // D50: System.IO.File (Directory, Path) in the composition entry's code, never in a using directive or alias.
    const mainType = !directive && rest[0] === 'IO' && segments[0] === 'System' && fileTypes.has(rest[1] ?? '')
    const refused = !mainType && refusedNamespace(policy, source, token, segments, directive, [])
    if (refused || (directive && joined === 'System.Guid')) report(token.offset, joined)
    else if (rest[0] !== undefined && BUILTIN_TYPES.has(rest[0]) && !fileTypes.has(rest[0])) report(token.offset, rest[0])
  })
  for (const token of source.tokens) {
    if (token.value === 'NewGuid' || token.value.startsWith('CreateVersion')) report(token.offset, `Guid.${token.value}`)
  }
}

const UNROLED_REFUSED: ReadonlySet<string> = new Set([...FILE_TYPES, ...NETWORK_TYPES])

/** D50 for a C# file with no built-in role: no file or network type, by any segment of a name. */
function unroledViolations(layout: DotnetLayout, source: Source, violations: DotnetViolation[]): void {
  eachName(source, (segments, token) => {
    const name = segments.find((segment) => UNROLED_REFUSED.has(segment))
    if (name !== undefined) {
      violations.push(violationAt(source, token.offset, 'CS-file-types', `file or network type outside ${layout.mainFile}: ${name} (D50)`))
    }
  })
}

/**
 * G2 for C#: a reference from a layer file to a type another layer of its component declares must be an edge
 * of the layers contract, and a layer may not reach its own component's face, as a Node layer may not import
 * its own index.ts. Each finding once per file, at its first use.
 */
function layerViolations(
  policy: DotnetExtractionPolicy,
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
    // #94 review Y1, Node's G1: a module factory may be imported by its face, or as a type by its
    // infrastructure. In C# a type use is the factory type named as such; `new T` and `T.Member` are values.
    if (types.factories.get(key) === source.place?.module && (tier.layer !== policy.factoryTypeLayer || reference.value)) {
      message = `layer names its module's factory: ${reference.type} (Node: ${policy.layout.nodeFactory(source.place?.module ?? null)} only from its module face, or as a type from ${policy.factoryTypeLayer})`
    } else if (target === undefined || target.component !== tier.component || target.layer === tier.layer) {
      continue
    } else if (target.layer === null) {
      message = `layer references its own component's face: ${reference.type} (${tier.component})`
    } else if (!layerEdges.has(`${tier.layer} --> ${target.layer}`)) {
      message = `layer reference not in ${policy.contracts.layers}: ${tier.layer} -> ${target.layer} (${tier.component})`
    }
    if (message === null || reported.has(message)) continue
    reported.add(message)
    violations.push(violationAt(source, reference.offset, 'CS-layer-edge', message))
  }
}

function record(found: Found, edge: string, source: Source, offset: number): void {
  if (!found.has(edge)) found.set(edge, { file: source.file, line: lineAt(source.text, offset) })
}

/** The offset and arguments of every construction of the configured manifest type, including dotted names. */
function manifestConstructions(policy: DotnetExtractionPolicy, tokens: readonly CsToken[]): Array<{ offset: number; start: number }> {
  return tokens.flatMap((token, index) => {
    if (token.value !== 'new') return []
    // P9-6 confirm C3: the global qualifier still selects the same type.
    const first = tokens[index + 1]?.value === 'global' && tokens[index + 2]?.value === '::' ? index + 3 : index + 1
    const name = dottedName(tokens, first)
    const open = first + 2 * name.length - 1
    return policy.isManifest(name.at(-1)) && tokens[open]?.value === '(' ? [{ offset: token.offset, start: open + 1 }] : []
  })
}

/** Does the with-expression initialiser whose `{` is at `open` set a member of Manifest? */
function setsManifest(policy: DotnetExtractionPolicy, tokens: readonly CsToken[], open: number): boolean {
  let depth = 0
  for (let at = open; at < tokens.length; at += 1) {
    const value = elementAt(tokens, at).value
    if (value === '{' || value === '(' || value === '[') depth += 1
    else if (value === '}' || value === ')' || value === ']') depth -= 1
    if (depth === 0) return false
    if (depth === 1 && policy.isManifestMember(value) && tokens[at + 1]?.value === '=') return true
  }
  return false
}

/** Refuse forms the extractor cannot trace (P9-6 R1, R3, R4). The kernel may construct its own records. */
function refusedForms(policy: DotnetExtractionPolicy, source: Source, violations: DotnetViolation[]): void {
  const kernel = policy.layout.isKernel(source.file)
  const manifest = policy.layout.manifestFiles.includes(source.file)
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
    } else if (!kernel && token.value === 'new' && next?.value === '(') {
      message = 'target-typed new(...): name the type, so a manifest cannot be built where the events check does not read it (P9-6 review R4)'
    } else if (token.value === 'with' && next?.value === '{' && (manifest || (!kernel && setsManifest(policy, source.tokens, index + 1)))) {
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

/** Read owner lists and created tables from a factory. A created table absent from every list belongs to
 * the module. Every execute and prepare statement must independently satisfy the SQL ownership rule. */
function factoryEdges(policy: DotnetExtractionPolicy, source: Source, module: string, found: Found, sql: SqlOwners, violations: DotnetViolation[]): void {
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
  // with the module as owner, as in the Node factory check.
  source.tokens.forEach((token, index) => {
    // P9-6 confirm C1: `database?.Exec(...)` calls it as surely as `database.Exec(...)`.
    const access = source.tokens[index - 1]?.value
    if (!policy.isStatement(token.value) || (access !== '.' && access !== '?.')) return
    const reader: Reader = { tokens: source.tokens, text: source.text, at: index + 1 }
    const statement = take(reader, '(') ? takeString(reader) : null
    if (statement === null || !take(reader, ')')) {
      // A literal that is not plain was reported above.
      const argument = source.tokens[index + 2]?.value
      if (argument !== '0' && argument !== '$') report(token.offset, `.${token.value}( in a factory takes one plain string literal`)
      return
    }
    const findings: Violation[] = []
    policy.checkStatement(statement.value, module, source.file, lineAt(source.text, statement.offset), true, sql.owned, sql.tableOwner, findings)
    for (const finding of findings) violations.push({ rule: 'CS-factory-sql', file: finding.file, line: finding.line, message: `factory SQL: ${finding.message}` })
  })

  const listed = new Set<string>()
  source.tokens.forEach((token, index) => {
    if (!policy.isOwnerMethod(token.value) || source.tokens[index + 1]?.value !== '(') return
    const reader: Reader = { tokens: source.tokens, text: source.text, at: index + 2 }
    const owner = takeString(reader)
    const tables = owner !== null && take(reader, ',') ? takeStrings(reader) : null
    if (owner === null || tables === null || !take(reader, ',')) {
      report(token.offset, `owner list is not literal: ${policy.ownerMethod}("<owner>", new string[] { "<table>", ... }, ...)`)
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

/** S-10 requires the configured literal table list to contain precisely the tables in the data contract. */
function tableListViolations(policy: DotnetExtractionPolicy, source: Source, designed: ReadonlySet<string>, violations: DotnetViolation[]): void {
  const start = source.tokens.findIndex((_, index) => policy.tablePattern.every((value, at) => source.tokens[index + at]?.value === value))
  const reader: Reader = { tokens: source.tokens, text: source.text, at: start + policy.tablePattern.length }
  const listed: Array<{ value: string; offset: number }> = []
  const literal = start >= 0 && takeList(reader, () => {
    const table = takeString(reader)
    if (table !== null) listed.push(table)
    return table !== null
  })
  if (!literal) {
    violations.push(violationAt(source, 0, 'CS-table-list', `${policy.tableTitle} is not a literal list: ${policy.tableProperty} { get; } = new[] { "<table>", ... }`))
    return
  }
  const names = new Set(listed.map((table) => table.value))
  for (const table of listed) {
    if (!designed.has(table.value)) violations.push(violationAt(source, table.offset, 'CS-table-list', `${policy.tableTitle} lists a table not in ${policy.contracts.data}: ${table.value}`))
  }
  for (const table of [...designed].sort()) {
    if (!names.has(table)) violations.push(violationAt(source, 0, 'CS-table-list', `${policy.tableTitle} lacks a table of ${policy.contracts.data}: ${table}`))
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

/** Extract each configured C# diagram and its ordered findings from source text. */
function extractDiagrams(policy: DotnetExtractionPolicy, srcDir: string, contractsDir: string): DotnetDiagrams {
  const { layout, contracts: selectors, designedTables } = policy
  const contracts = loadContracts(contractsDir)
  const violations: DotnetViolation[] = []
  const modules: Found = new Map()
  const components = new Map([...layout.componentContracts.keys()].map(module => [module, new Map<string, { file: string; line: number }>()]))
  const events: Found = new Map()
  const data: Found = new Map()

  if (existsSync(srcDir)) {
    for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
      if (entry.isDirectory() && !layout.projectModules.has(entry.name)) {
        violations.push({ rule: 'CS-layout', file: entry.name, line: 1, message: `unknown project (projects: ${[...layout.projectModules.keys()].join(', ')})` })
      }
    }

    const sources = filesUnder(srcDir, '.cs')
      // A file in an unknown project directory is reported once, with its directory.
      .filter((file) => !file.includes('/') || layout.projectModules.has(elementAt(file.split('/'), 0)))
      .map((file) => readSource(layout, srcDir, file, violations))
    const names: Names = { known: new Set(), types: new Map() }
    const internalTypes = new Set<string>()
    for (const source of sources) {
      const declared = names.types.get(source.namespace) ?? new Set<string>()
      for (const type of source.types) {
        declared.add(type.name)
        // A short name can denote several generic arities. Treat it as internal across a
        // component boundary whenever any declaration of that name is internal.
        if (!type.public) internalTypes.add(`${source.namespace}.${type.name}`)
      }
      names.types.set(source.namespace, declared)
      const parts = source.namespace === '' ? [] : source.namespace.split('.')
      for (let length = 1; length <= parts.length; length += 1) names.known.add(parts.slice(0, length).join('.'))
    }

    // G2: which component and layer declares each type of a component's layers or face.
    const layerTypes = new Map<string, Tier>()
    for (const source of sources) {
      if (source.tier === null) continue
      for (const { name: type } of source.types) {
        const key = `${source.namespace}.${type}`
        const known = layerTypes.get(key)
        if (known !== undefined && known.layer !== source.tier.layer) {
          violations.push({ rule: 'CS-layer-edge', file: source.file, line: 1, message: `type ${type} is declared in two layers (${known.layer ?? 'face'}, ${source.tier.layer ?? 'face'})` })
        }
        layerTypes.set(key, source.tier)
      }
    }
    const layerEdges = contractEdges(contracts, selectors.layers)
    // #94 review Y1: collect each factory type and the module that owns it.
    const factories = new Map<string, string>()
    for (const source of sources) {
      const module = layout.factoryModule(source.file)
      if (module === undefined) continue
      for (const { name } of source.types) factories.set(`${source.namespace}.${name}`, module)
    }

    // The same maps checkData builds from designedTables, for the factory statements.
    const tableOwner = new Map(designedTables(contracts).map(({ owner, table }): [string, string] => [table, owner]))
    const owned = new Map<string, Set<string>>()
    for (const [table, owner] of tableOwner) owned.set(owner, (owned.get(owner) ?? new Set<string>()).add(table))

    for (const source of sources) {
      publisherRequests(policy, source, violations)
      refusedForms(policy, source, violations)
      const from = source.place
      const found = references(layout, source, names, violations)
      const tier = source.tier
      if (tier !== null && tier.layer !== null) {
        const layered = { component: tier.component, layer: tier.layer }
        layerViolations(policy, source, layered, found, { layers: layerTypes, factories }, layerEdges, violations)
      }
      const role = layout.builtinRole(source.file, source.tier)
      if (role !== null) builtinViolations(policy, source, role, violations)
      else unroledViolations(layout, source, violations)
      // A name of the file's own namespace is no module or component reference.
      const reported = new Set<string>()
      for (const reference of found.filter((each) => each.namespace !== source.namespace)) {
        const to = layout.namespacePlace(reference.namespace)
        if (from === null || to === null) continue
        if (reference.type !== null) {
          const key = `${reference.namespace}.${reference.type}`
          const owner = factories.get(key)
          const foreignFactory = owner !== undefined && owner !== from.module && source.file !== layout.mainFile
          const peer = from.module === to.module && from.component !== to.component && layerTypes.has(key) &&
            !layout.manifestFiles.includes(source.file)
          if (!reported.has(key) && (foreignFactory || (peer && internalTypes.has(key)))) {
            reported.add(key)
            const rule = foreignFactory ? 'CS-module-edge' : 'CS-component-edge'
            const boundary = foreignFactory ? 'database factory of another module' : 'internal type of another component'
            violations.push(violationAt(source, reference.offset, rule, `reference to ${boundary}: ${key}`))
          }
        }
        const edges = layout.placeEdges(from, to)
        if (edges.module !== null) record(modules, edges.module, source, reference.offset)
        const component = components.get(from.module)
        if (component && edges.component !== null && !layout.rootAllows(source.file, edges.component)) {
          record(component, edges.component, source, reference.offset)
        }
      }

      const constructions = manifestConstructions(policy, source.tokens)
      const manifest = policy.layout.manifestFiles.includes(source.file)
      const extra = manifest ? constructions.slice(1) : constructions
      for (const construction of extra) {
        violations.push(violationAt(source, construction.offset, 'CS-manifest-literal', manifest
          ? `manifest is not literal: one new ${policy.manifestType}(...) per manifest file`
          : `new ${policy.manifestType}(...) outside the module manifests (${layout.manifestFiles.map(file => path.basename(file)).join(', ')})`))
      }
      if (manifest) {
        const first = constructions[0]
        const edges = first === undefined ? { offset: 0 } : manifestEdges(source, first.start)
        if ('offset' in edges) {
          violations.push(violationAt(source, edges.offset, 'CS-manifest-literal', `manifest is not literal: new ${policy.manifestType}(${policy.manifestArgs}) with literal dictionaries`))
        } else {
          for (const event of edges) record(events, event.edge, source, event.offset)
        }
      }

      const module = layout.factoryModule(source.file)
      if (module !== undefined) factoryEdges(policy, source, module, data, { owned, tableOwner }, violations)
    }

    const tableList = sources.find((source) => source.file === layout.tableListFile)
    const designed = new Set(designedTables(contracts).map(({ table }) => table))
    if (tableList === undefined) violations.push({ rule: 'CS-table-list', file: layout.tableListFile, line: 1, message: `${policy.tableTitle} is missing (S-10)` })
    else tableListViolations(policy, tableList, designed, violations)
  }

  const designedData = new Set(designedTables(contracts).map(({ owner, table }) => `${owner} --> ${table}`))
  const diagrams: DotnetDiagrams['diagrams'] = []
  function chart(name: string, designed: Set<string>, found: Found, rule: string, label: string) {
    diagrams.push({ name, comparison: judge(designed, found, rule, label + ' ' + name, violations) })
  }
  chart(selectors.modules, contractEdges(contracts, selectors.modules), modules, 'CS-module-edge', 'module edge not in')
  for (const [module, name] of layout.componentContracts) {
    const found = components.get(module)
    if (found === undefined) throw new Error('missing component graph: ' + module)
    chart(name, contractEdges(contracts, name), found, 'CS-component-edge', 'component edge not in')
  }
  chart(selectors.events, contractEdges(contracts, selectors.events), events, 'CS-event-edge', 'event edge not in')
  chart(selectors.data, designedData, data, 'CS-data-edge', 'table not in')
  violations.sort((left, right) => (left.file === right.file ? left.line - right.line : left.file < right.file ? -1 : 1))
  return { diagrams, violations }
}

/** The historic four-field result is defined only for the single component chart it can represent. */
export function runDotnetExtractor(policy: DotnetExtractionPolicy) {
  function componentChart() {
    const [name] = policy.layout.componentContracts.values()
    if (name === undefined || policy.layout.componentContracts.size !== 1) {
      throw new Error('the four-diagram compatibility result requires exactly one component graph')
    }
    return name
  }
  function extractDotnet(srcDir: string, contractsDir: string): DotnetResult {
    componentChart()
    const { diagrams, violations } = extractDiagrams(policy, srcDir, contractsDir)
    const [modules, components, events, data] = diagrams
    if (!modules || !components || !events || !data) throw new Error('missing C# compatibility diagram')
    return { modules: modules.comparison, components: components.comparison, events: events.comparison,
      data: data.comparison, violations }
  }
  const line = ({ name, comparison }: DotnetDiagrams['diagrams'][number]) => summaryLine('dotnet ' + name, comparison)
  function dotnetSummaryLines(result: DotnetResult): string[] {
    const { modules, events, data } = policy.contracts
    const sections: Array<[string, Comparison]> = [[modules, result.modules], [componentChart(), result.components],
      [events, result.events], [data, result.data]]
    return sections.map(([name, comparison]) => line({ name, comparison }))
  }
  return { extractDotnet, dotnetSummaryLines,
    extractDiagrams: (srcDir: string, contractsDir: string) => extractDiagrams(policy, srcDir, contractsDir),
    summaryDiagrams: (result: DotnetDiagrams) => result.diagrams.map(line),
  }
}

const NO_FILE_TYPES: ReadonlySet<string> = new Set()

export function configuredDotnetExtractor(config: LibraryConfig, placement: { factorySuffix: string }) {
  const layout = configuredDotnetLayout(config, placement.factorySuffix)
  const { bindings, namespaces } = config.dotnet
  const allowedFiles = new Set(config.dotnet.mainFileTypes)
  const httpLayers = config.node.builtins.layers.filter(layer => layer.imports.includes('node:http')).map(layer => layer.layer)
  const statements = new Set([bindings.execute, bindings.prepare])
  const setters = new Set([bindings.publishes, bindings.handles])
  const argument = (member: string) => '<' + member.charAt(0).toLowerCase() + member.slice(1) + '>'
  const policy: DotnetExtractionPolicy = {
    layout, publishers: config.publishers, contracts: config.contracts, namespaces, systemTypes: namespaces.includes('System'),
    webJson: tier => tier !== null && tier.layer !== null && httpLayers.includes(tier.layer) && config.flows.webParticipants.includes(tier.component),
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
