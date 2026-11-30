// The C# design-vs-code extractor (P9-6). It reads the module, lending-component, event and table edges of
// apps/dotnet/src and compares them with the same contracts, through the same comparer, as the Node
// extractor. By D39 an edge the contracts do not have fails the check, naming its file and line, as G1-G4 do
// for Node. It reads text only, through codeView (comments and literal text blanked, offsets kept), and runs
// nothing. Modules come from namespace references, not project references: "built" means used, as in Node,
// and the compiler and the pinned project files already refuse an undeclared project reference.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { elementAt, group } from './checked.ts'
import { loadContracts } from './contracts.ts'
import { codeView, csTokens, lineAt, type CsToken } from './dotnet-build-files.ts'
import { compare, contractEdges, placeEdges, summaryLine, type Comparison, type Place } from './extract.ts'
import { checkStatement, designedTables } from './g4-data.ts'
import type { Violation } from './gate.ts'
import { relativeName } from './layout.ts'

/** A finding in a C# file; `file` is relative to src/. */
export type DotnetViolation = { file: string; line: number; message: string }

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

// P9-6 review R7: Node's lending/ holds only index.ts, database.ts and module.ts at its top (layout.ts).
const LENDING_TOP_FILES: ReadonlySet<string> = new Set(['LendingModule.cs', 'LendingDatabase.cs', 'TestAccess.cs'])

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
}

/** The namespaces the files declare (with every prefix, which C# declares with them) and their types. */
type Names = { known: Set<string>; types: Map<string, Set<string>> }

/** Each edge with the file and line of its first occurrence. */
type Found = Map<string, { file: string; line: number }>

type Reader = { tokens: readonly CsToken[]; text: string; at: number }

function violationAt(source: { file: string; text: string }, offset: number, message: string): DotnetViolation {
  return { file: source.file, line: lineAt(source.text, offset), message }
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
  if (module === 'lending' && parts.length === 2 && !LENDING_TOP_FILES.has(elementAt(parts, 1))) {
    return { problem: `a top-level Lending file is one of ${[...LENDING_TOP_FILES].join(', ')}, as Node's lending/ holds only index.ts, database.ts and module.ts` }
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
    violations.push(violationAt({ file, text }, offset, message))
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

  const place = placeOf(file)
  if ('problem' in place) {
    report(0, place.problem)
    return { file, text, tokens, namespace, body, place: null, types }
  }
  // '' here is a namespace already refused above, or none in a file without types.
  if (namespace !== '' && namespace !== place.namespace) {
    report(body, `namespace ${namespace} does not match the file's place: ${file} is in namespace ${place.namespace}`)
  }
  return { file, text, tokens, namespace, body, place: { module: place.module, component: place.component }, types }
}

/** The namespaces a name is looked up in from `context`, innermost first, the global one ('') last. */
function enclosing(context: string): string[] {
  const parts = context === '' ? [] : context.split('.')
  const scopes: string[] = []
  for (let length = parts.length; length >= 0; length -= 1) scopes.push(parts.slice(0, length).join('.'))
  return scopes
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
): { namespace: string } | { unknown: string } | null {
  const first = elementAt(segments, 0)
  for (const scope of enclosing(context)) {
    if (names.types.get(scope)?.has(first) === true) return { namespace: scope }
    let namespace = scope === '' ? first : `${scope}.${first}`
    if (!namespaceAllowed || !names.known.has(namespace)) continue
    let index = 1
    while (index < segments.length && names.known.has(`${namespace}.${elementAt(segments, index)}`)) {
      namespace = `${namespace}.${elementAt(segments, index)}`
      index += 1
    }
    const next = segments[index]
    if (next !== undefined && names.types.get(namespace)?.has(next) !== true) return { unknown: `${namespace}.${next}` }
    return { namespace }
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

/** Every namespace one file references, with its offset: using directives, qualified names, ancestor types. */
function references(source: Source, names: Names, violations: DotnetViolation[]): Array<{ namespace: string; offset: number }> {
  const found: Array<{ namespace: string; offset: number }> = []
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
    const segments = dottedName(source.tokens, index)
    const directive = depth === 0 && isUsingTarget(source.tokens, index)
    const resolved = resolve(segments, context, segments.length > 1 || directive, names)
    if (resolved === null) return
    if ('unknown' in resolved) {
      // A name outside Library (a namespace declared in a wrongly placed file) is that file's violation.
      if (resolved.unknown.startsWith('Library.')) {
        violations.push(violationAt(source, token.offset, `unknown namespace or type: ${resolved.unknown}`))
      }
      return
    }
    // A type of the file's own namespace is not a reference.
    if (resolved.namespace !== source.namespace) found.push({ namespace: resolved.namespace, offset: token.offset })
  })
  return found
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
    } else if ((token.value === 'this' && previous === '(' && isIdentifier(next) && !NOT_A_TYPE.has(next.value))
      || (token.value === 'extension' && previous !== '.' && (next?.value === '(' || next?.value === '<'))) {
      message = 'an extension method reaches its namespace\'s callers without a name the extractor can see (P9-6 review R3)'
    } else if (!commons && token.value === 'new' && next?.value === '(') {
      message = 'target-typed new(...): name the type, so a manifest cannot be built where the events check does not read it (P9-6 review R4)'
    } else if (token.value === 'with' && next?.value === '{' && (manifest || (!commons && setsManifest(source.tokens, index + 1)))) {
      message = 'a with-expression on a manifest builds one the events check cannot read (P9-6 review R4)'
    }
    if (message !== null) violations.push(violationAt(source, token.offset, message))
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
    violations.push(violationAt(source, offset, message))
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
    for (const finding of findings) violations.push({ file: finding.file, line: finding.line, message: `factory SQL: ${finding.message}` })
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
    violations.push(violationAt(source, 0, 'Tables.All is not a literal list: All { get; } = new[] { "<table>", ... }'))
    return
  }
  const names = new Set(listed.map((table) => table.value))
  for (const table of listed) {
    if (!designed.has(table.value)) violations.push(violationAt(source, table.offset, `Tables.All lists a table not in data: ${table.value}`))
  }
  for (const table of [...designed].sort()) {
    if (!names.has(table)) violations.push(violationAt(source, 0, `Tables.All lacks a table of data: ${table}`))
  }
}

/** Compare one diagram's edges with the code's; every edge the diagram lacks is a violation at its first use. */
function judge(designed: Set<string>, found: Found, label: string, violations: DotnetViolation[]): Comparison {
  const comparison = compare(designed, new Set(found.keys()))
  for (const edge of comparison.notDesigned) {
    const at = found.get(edge)
    if (at !== undefined) violations.push({ ...at, message: `${label}: ${edge}` })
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
        violations.push({ file: entry.name, line: 1, message: `unknown project (projects: ${[...PROJECT_MODULES.keys()].join(', ')})` })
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

    // The same maps checkData builds from designedTables, for the factory statements.
    const tableOwner = new Map(designedTables(contracts).map(({ owner, table }): [string, string] => [table, owner]))
    const owned = new Map<string, Set<string>>()
    for (const [table, owner] of tableOwner) owned.set(owner, (owned.get(owner) ?? new Set<string>()).add(table))

    for (const source of sources) {
      refusedForms(source, violations)
      const from = source.place
      for (const reference of references(source, names, violations)) {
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
        violations.push(violationAt(source, construction.offset, manifest
          ? 'manifest is not literal: one new Manifest(...) per manifest file'
          : 'new Manifest(...) outside the module manifests (CatalogueModule.cs, LendingModule.cs)'))
      }
      if (manifest) {
        const first = constructions[0]
        const edges = first === undefined ? { offset: 0 } : manifestEdges(source, first.start)
        if ('offset' in edges) {
          violations.push(violationAt(source, edges.offset, 'manifest is not literal: new Manifest(<publishes>, <handles>) with literal dictionaries'))
        } else {
          for (const event of edges) record(events, event.edge, source, event.offset)
        }
      }

      const factory = FACTORY.exec(source.file)
      const module = factory === null ? undefined : PROJECT_MODULES.get(`Library.${group(factory, 1)}`)
      if (module !== undefined) factoryEdges(source, module, data, { owned, tableOwner }, violations)
    }

    const tableList = sources.find((source) => source.file === TABLE_LIST_FILE)
    const designed = new Set(designedTables(contracts).map(({ table }) => table))
    if (tableList === undefined) violations.push({ file: TABLE_LIST_FILE, line: 1, message: 'Tables.All is missing (S-10)' })
    else tableListViolations(tableList, designed, violations)
  }

  const designedData = new Set(designedTables(contracts).map(({ owner, table }) => `${owner} --> ${table}`))
  const result: DotnetResult = {
    modules: judge(contractEdges(contracts, 'modules'), modules, 'module edge not in modules', violations),
    components: judge(contractEdges(contracts, 'lending-components'), components, 'component edge not in lending-components', violations),
    events: judge(contractEdges(contracts, 'events'), events, 'event edge not in events', violations),
    data: judge(designedData, data, 'table not in data', violations),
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
