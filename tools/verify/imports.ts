// The import graph of an app's src/ (G1, G2, G4 and the actual model): every file read, each reference resolved
// against the disk (J4), and the value-import cycles (J11). V-6 (D52, D53): a file is read through
// TypeScript's parser (source.ts); the hand lexer was retired in step 5. The result types and ImportError live in
// scanned.ts.
import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

import { elementAt } from './checked.ts'
import { repositoryPolicy } from './repository-config.ts'
import { ImportError, type ImportRef, type Scanned, type Token } from './scanned.ts'
import { parse, scanTree, tokensOf } from './source.ts'

// Second review addition: relative specifiers use only these characters (URL and path agree).
export const RELATIVE_SPECIFIER = /^\.\.?\/[A-Za-z0-9._/-]+$/
const BUILTIN_SPECIFIER = /^node:[a-z0-9_/]+$/

/**
 * The token stream of one source file, in the hand lexer's shape (G3's manifests, G6, G8 and the parity gate read
 * it): parsed, then read by the parser's own scanner (source.ts tokensOf). ImportError when it cannot be analysed.
 */
export function tokenize(source: string, file: string): Token[] {
  return tokensOf(parse(source, file))
}

/** Scan one source file for imports, re-exports, dynamic-loading hazards, SQL and calls, from its syntax tree. */
export function scanSource(source: string, file: string): Scanned<string> {
  return scanTree(parse(source, file))
}

/** Scan one source file for import and re-export references. */
export function scanImports(source: string, file: string): ImportRef[] {
  return scanSource(source, file).refs
}

export type Resolved =
  | { kind: 'file'; path: string }
  | { kind: 'builtin'; name: string }

function repositorySourceLabel(): string {
  return path.basename(repositoryPolicy().library.roots.nodeSource)
}

/** Resolve one specifier against a file inside srcDir. */
export function resolveImport(
  fromFile: string,
  specifier: string,
  srcDir: string,
  sourceLabel?: string,
): Resolved {
  // Review additions: Node resolves a specifier as a URL and this gate as a path. Node drops a
  // query or fragment, decodes %XX, reads "\\" as "/" and deletes tabs and newlines, so anything
  // outside a plain character set could make the two disagree.
  if (specifier.startsWith('node:') ? !BUILTIN_SPECIFIER.test(specifier) : (specifier.startsWith('.') && !RELATIVE_SPECIFIER.test(specifier))) {
    throw new Error(`specifier may only use A-Z a-z 0-9 . _ / -: ${JSON.stringify(specifier)}`)
  }

  if (specifier.startsWith('node:')) {
    return { kind: 'builtin', name: specifier.slice('node:'.length) }
  }

  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    const root = path.resolve(srcDir)
    const resolved = path.resolve(path.dirname(path.resolve(fromFile)), specifier)
    if (!resolved.endsWith('.ts')) {
      throw new Error(`relative import must name a .ts file: ${specifier}`)
    }
    const relative = path.relative(root, resolved)
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      const label = sourceLabel ?? repositorySourceLabel()
      throw new Error(`import leaves ${label}: ${specifier}`)
    }
    let target
    try {
      target = statSync(resolved)
    } catch {
      throw new Error(`unresolved import ${specifier}`)
    }
    if (!target.isFile()) {
      throw new Error(`unresolved import ${specifier}`)
    }

    // Walk from src/ to the target: every segment must exist with exactly this spelling and no
    // segment may be a symlink, so the URL a runtime resolves and the path this gate reads agree.
    let current = root
    for (const segment of relative.split(path.sep).filter((part) => part !== '')) {
      let entries: string[]
      try {
        entries = readdirSync(current)
      } catch {
        throw new Error(`unresolved import ${specifier}`)
      }
      if (!entries.includes(segment)) {
        throw new Error(`unresolved import ${specifier}`)
      }
      current = path.join(current, segment)
      let stats
      try {
        stats = lstatSync(current)
      } catch {
        throw new Error(`unresolved import ${specifier}`)
      }
      if (stats.isSymbolicLink()) {
        throw new Error(`import through a symlink: ${specifier}`)
      }
    }
    return { kind: 'file', path: resolved }
  }

  throw new Error(`package import not allowed: ${specifier}`)
}

export type ImportEdge = {
  from: string
  to: string
  line: number
  typeOnly: boolean
  kind: ImportRef['kind']
}

export type ImportHazard = { file: string; line: number; name: string }

export type ImportSqlTemplate = { file: string; line: number; text: string }

export type ImportSqlMisuse = { file: string; line: number; otherTag: boolean }

export type ImportCall<Name extends string = string> = {
  file: string
  line: number
  name: Name
  arg: string | null
  checked: boolean
}

export type ImportGraph<Name extends string = string> = {
  files: string[]
  edges: ImportEdge[]
  others: string[]
  hazards: ImportHazard[]
  sqlTemplates: ImportSqlTemplate[]
  sqlMisuses: ImportSqlMisuse[]
  calls: ImportCall<Name>[]
}

/** Build the import graph for every .ts file under srcDir, plus everything else. */
export function buildImportGraph(srcDir: string): ImportGraph<string> {
  return readImportGraph(srcDir, scanSource, repositorySourceLabel())
}

/** Resolution and graph ordering are common to readers with different source bindings. */
export function readImportGraph<Name extends string>(
  srcDir: string,
  read: (source: string, file: string) => Scanned<Name>,
  sourceLabel?: string,
): ImportGraph<Name> {
  const root = path.resolve(srcDir)
  const dirents = readdirSync(root, { withFileTypes: true, recursive: true })
  const files: string[] = []
  const others: string[] = []

  for (const entry of dirents) {
    const parent = entry.parentPath
    const absolute = path.resolve(parent, entry.name)
    if (entry.isDirectory()) {
      if (entry.name.endsWith('.ts')) others.push(absolute)
      continue
    }
    if (entry.isFile() && entry.name.endsWith('.ts')) {
      files.push(absolute)
    } else {
      others.push(absolute)
    }
  }
  files.sort()
  others.sort()

  const edges: ImportEdge[] = []
  const hazards: ImportHazard[] = []
  const sqlTemplates: ImportSqlTemplate[] = []
  const sqlMisuses: ImportSqlMisuse[] = []
  const calls: ImportCall<Name>[] = []
  for (const file of files) {
    const source = readFileSync(file, 'utf8')
    const scanned = read(source, file)
    for (const hazard of scanned.hazards) {
      hazards.push({ file, line: hazard.line, name: hazard.name })
    }
    for (const template of scanned.sqlTemplates) {
      sqlTemplates.push({ file, line: template.line, text: template.text })
    }
    for (const misuse of scanned.sqlMisuses) {
      sqlMisuses.push({ file, line: misuse.line, otherTag: misuse.otherTag === true })
    }
    for (const call of scanned.calls) {
      calls.push({ file, line: call.line, name: call.name, arg: call.arg, checked: call.checked })
    }
    for (const ref of scanned.refs) {
      let resolved: Resolved
      try {
        resolved = resolveImport(file, ref.specifier, root, sourceLabel)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        throw new ImportError(file, ref.line, message)
      }
      edges.push({
        from: file,
        to: resolved.kind === 'file' ? resolved.path : `node:${resolved.name}`,
        line: ref.line,
        typeOnly: ref.typeOnly,
        kind: ref.kind,
      })
    }
  }

  return { files, edges, others, hazards, sqlTemplates, sqlMisuses, calls }
}

/** Return one entry per value-import cycle in the graph. */
export function findCycles(graph: Pick<ImportGraph, 'files' | 'edges'>): string[][] {
  const nodes = [...graph.files].sort()
  const adjacency = new Map<string, string[]>()
  for (const node of nodes) adjacency.set(node, [])
  for (const edge of graph.edges) {
    if (edge.typeOnly) continue
    if (edge.to.startsWith('node:')) continue
    const targets = adjacency.get(edge.from)
    if (targets === undefined || !adjacency.has(edge.to)) continue
    if (!targets.includes(edge.to)) targets.push(edge.to)
  }

  let nextIndex = 0
  const indices = new Map<string, number>()
  const lowLinks = new Map<string, number>()
  const onStack = new Set<string>()
  const stack: string[] = []
  const components: string[][] = []

  function strongConnect(node: string): void {
    indices.set(node, nextIndex)
    lowLinks.set(node, nextIndex)
    nextIndex += 1
    stack.push(node)
    onStack.add(node)

    for (const target of adjacency.get(node) ?? []) {
      if (!indices.has(target)) {
        strongConnect(target)
        lowLinks.set(
          node,
          Math.min(lowLinks.get(node) as number, lowLinks.get(target) as number),
        )
      } else if (onStack.has(target)) {
        lowLinks.set(
          node,
          Math.min(lowLinks.get(node) as number, indices.get(target) as number),
        )
      }
    }

    if (lowLinks.get(node) === indices.get(node)) {
      const component: string[] = []
      let current = ''
      do {
        current = stack.pop() as string
        onStack.delete(current)
        component.push(current)
      } while (current !== node)
      const selfLoop =
        component.length === 1 &&
        (adjacency.get(elementAt(component, 0)) ?? []).includes(elementAt(component, 0))
      if (component.length > 1 || selfLoop) {
        components.push([...component].sort())
      }
    }
  }

  for (const node of nodes) {
    if (!indices.has(node)) strongConnect(node)
  }

  components.sort((a, b) => (elementAt(a, 0) < elementAt(b, 0) ? -1 : elementAt(a, 0) > elementAt(b, 0) ? 1 : 0))
  return components
}
