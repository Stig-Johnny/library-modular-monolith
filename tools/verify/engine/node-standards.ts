import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import type { LibraryConfig } from './config.ts'
import { configuredLayout } from './node-layout.ts'
import { scanFailure } from '../gate.ts'
import { RELATIVE_SPECIFIER, tokenize } from '../imports.ts'
import type { Token } from '../scanned.ts'

/** `rule` is the id in tools/verify/rules.ts (D52). */
export type StandardsViolation = { rule: string; file: string; line: number; message: string }

type Source = { file: string; absolute: string; text: string; tokens: Token[] }
type TestDirs = { srcDir: string; testDir: string; base: string }

type StandardsPolicy = {
  sourceLabel: string
  isEntry(file: string, relativeSource: string): boolean
  isFace(file: string, srcDir: string): boolean
  reachesWriter(statement: ModuleStatement, srcDir: string): boolean
  writerAdvice: string
  permitsBuiltin(specifier: string): boolean
  permitsFs(relativeFile: string, name: string): boolean
  permitsTool(target: string, base: string): boolean
  relativeAdvice: string
}

function within(target: string, dir: string): boolean {
  const relative = path.relative(dir, target)
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
}

/** Rule 5: every entry under test/ is a directory or a regular .ts file, so G8 reads all a test can run (review N1). */
function unreadTestEntries(testDir: string, base: string): StandardsViolation[] {
  if (!existsSync(testDir)) return []
  return readdirSync(testDir, { withFileTypes: true, recursive: true })
    .filter((entry) => !entry.isDirectory() && !(entry.isFile() && entry.name.endsWith('.ts')))
    .map((entry) => ({
      rule: 'G8-test-reads-only',
      file: path.relative(base, path.join(entry.parentPath, entry.name)),
      line: 1,
      message: 'a test file is a regular .ts file: G8 does not read any other, and it could write the flow log itself',
    }))
}

/** Rule 5: the ways to a built-in that pass by the import statements (process.getBuiltinModule, ...). */
const TEST_GLOBALS = new Set(['process', 'globalThis', 'require', 'getBuiltinModule', 'JSON'])

function typeScriptFiles(root: string): string[] {
  if (!existsSync(root)) return []
  return readdirSync(root, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort()
}

// Tests may hold non-ASCII on purpose (inputs the SQL capability must refuse); the test rule
// does not look at them, so test files are read with each such character as '?'.
const NOT_ASCII = /[^\t\n\x20-\x7e]/g

function load(root: string, base: string, lenient: boolean): Source[] {
  return typeScriptFiles(root).map((absolute) => {
    const raw = readFileSync(absolute, 'utf8')
    const text = lenient ? raw.replace(NOT_ASCII, '?') : raw
    return { file: path.relative(base, absolute), absolute, text, tokens: tokenize(text, absolute) }
  })
}

function isPunctuation(token: Token | undefined, value: string): boolean {
  return token?.type === 'punctuation' && token.value === value
}

function isIdentifier(token: Token | undefined, value: string): boolean {
  return token?.type === 'identifier' && token.value === value
}

/** Indexes of tokens inside the braces of `import {...}` and `export {...}` statements. */
function moduleBraceIndexes(tokens: Token[]): Set<number> {
  const inside = new Set<number>()
  for (const [index, token] of tokens.entries()) {
    if (!isIdentifier(token, 'import') && !isIdentifier(token, 'export')) continue
    let at = index + 1
    if (isIdentifier(tokens[at], 'type')) at += 1
    if (!isPunctuation(tokens[at], '{')) continue
    for (at += 1; at < tokens.length && !isPunctuation(tokens[at], '}'); at += 1) inside.add(at)
  }
  return inside
}

function castsWithoutReason(source: Source): StandardsViolation[] {
  const lines = source.text.split('\n')
  const renames = moduleBraceIndexes(source.tokens)
  const violations: StandardsViolation[] = []
  for (const [index, token] of source.tokens.entries()) {
    if (!isIdentifier(token, 'as') || renames.has(index)) continue
    if (isPunctuation(source.tokens[index - 1], '*')) continue
    if (isIdentifier(source.tokens[index + 1], 'const')) continue
    const above = lines[token.line - 2]?.trim() ?? ''
    if (!above.startsWith('//')) {
      violations.push({
        rule: 'G8-cast-reason',
        file: source.file,
        line: token.line,
        message: 'a cast (`as`) needs a one-line reason in a comment on the line above',
      })
    }
  }
  return violations
}

/** The index of the token that closes the bracket opened at `open`, or -1. */
function closing(tokens: Token[], open: number, left: string, right: string): number {
  let depth = 0
  for (let at = open; at < tokens.length; at += 1) {
    if (isPunctuation(tokens[at], left)) depth += 1
    if (isPunctuation(tokens[at], right)) {
      depth -= 1
      if (depth === 0) return at
    }
  }
  return -1
}

function assertionsInsideIf(source: Source): StandardsViolation[] {
  const violations: StandardsViolation[] = []
  const { tokens } = source
  for (const [index, token] of tokens.entries()) {
    if (!isIdentifier(token, 'if') || !isPunctuation(tokens[index + 1], '(')) continue
    const conditionEnd = closing(tokens, index + 1, '(', ')')
    if (conditionEnd < 0) continue
    const bodyStart = conditionEnd + 1
    const bodyEnd = isPunctuation(tokens[bodyStart], '{')
      ? closing(tokens, bodyStart, '{', '}')
      : tokens.findIndex((later, at) => at > bodyStart && (isPunctuation(later, ';') || later.line > (tokens[bodyStart]?.line ?? 0)))
    const end = bodyEnd < 0 ? tokens.length : bodyEnd
    for (let at = bodyStart; at < end; at += 1) {
      const candidate = tokens[at]
      if (!isIdentifier(candidate, 'assert') || isPunctuation(tokens[at - 1], '.')) continue
      if (isPunctuation(tokens[at + 1], '.') && isIdentifier(tokens[at + 2], 'fail')) continue
      violations.push({
        rule: 'G8-assert-in-if',
        file: source.file,
        line: candidate?.line ?? token.line,
        message: 'an assertion inside an `if` can be skipped; assert the condition, then the value',
      })
    }
  }
  return violations
}

/** Names a file exports: declarations, `export { a, b as c }` and re-exports by name. */
export function exportedNames(tokens: Token[]): { name: string; line: number }[] {
  const names: { name: string; line: number }[] = []
  for (const [index, token] of tokens.entries()) {
    if (!isIdentifier(token, 'export')) continue
    let at = index + 1
    if (isIdentifier(tokens[at], 'type') && isPunctuation(tokens[at + 1], '{')) at += 1
    if (isPunctuation(tokens[at], '{')) {
      for (at += 1; at < tokens.length && !isPunctuation(tokens[at], '}'); at += 1) {
        const name = tokens[at]
        const next = tokens[at + 1]
        if (name?.type !== 'identifier' || isIdentifier(name, 'type') || isIdentifier(name, 'as')) continue
        if (isIdentifier(next, 'as')) continue
        names.push({ name: name.value, line: name.line })
      }
      continue
    }
    while (['async', 'declare', 'abstract'].some((word) => isIdentifier(tokens[at], word))) at += 1
    const kind = tokens[at]
    const name = tokens[at + 1]
    if (kind?.type === 'identifier' && ['function', 'const', 'let', 'class', 'type', 'interface'].includes(kind.value) && name?.type === 'identifier') {
      names.push({ name: name.value, line: name.line })
    }
  }
  return names
}

type ModuleStatement =
  | { kind: 'import'; line: number; target: string; names: string[] | 'all' }
  | { kind: 'reexport'; line: number; target: string; names: { local: string; exported: string }[] | 'all' }

/** Where an `export * from` or `export [type] { ... } from` statement ends (its specifier), or -1. */
function reexportSpecifier(tokens: Token[], index: number): number {
  let at = index + 1
  if (isPunctuation(tokens[at], '*')) {
    at += 1
    if (isIdentifier(tokens[at], 'as')) at += 2
  } else {
    if (isIdentifier(tokens[at], 'type')) at += 1
    if (!isPunctuation(tokens[at], '{')) return -1
    at = closing(tokens, at, '{', '}') + 1
    if (at === 0) return -1
  }
  return isIdentifier(tokens[at], 'from') && tokens[at + 1]?.type === 'string' ? at + 1 : -1
}

/**
 * Where an import statement ends (its specifier string), or -1 for a dynamic import, import.meta or
 * a form this does not read. The specifier is the string right after `import` or after a `from`
 * outside the braces: a string-named binding (`{ './ok.ts' as w }`) is not it (review P2-C).
 */
function importSpecifier(tokens: Token[], index: number): number {
  if (isPunctuation(tokens[index + 1], '(') || isPunctuation(tokens[index + 1], '.')) return -1
  if (tokens[index + 1]?.type === 'string') return index + 1
  let depth = 0
  for (let at = index + 1; at < tokens.length; at += 1) {
    const token = tokens[at]
    if (isPunctuation(token, '{')) depth += 1
    else if (isPunctuation(token, '}')) depth -= 1
    else if (depth === 0 && isIdentifier(token, 'from')) return tokens[at + 1]?.type === 'string' ? at + 1 : -1
    else if (depth === 0 && token?.type === 'string') return -1
  }
  return -1
}

/** The import or `export ... from` statement starting at a token: where its specifier is, and the specifier. */
function staticStatement(tokens: Token[], index: number): { isImport: boolean; end: number; specifier: string } | null {
  const token = tokens[index]
  const isImport = isIdentifier(token, 'import')
  if (!isImport && !isIdentifier(token, 'export')) return null
  const end = isImport ? importSpecifier(tokens, index) : reexportSpecifier(tokens, index)
  const specifier = tokens[end]
  if (end < 0 || specifier?.type !== 'string') return null
  return { isImport, end, specifier: specifier.value }
}

/** Names of `class X extends ...Error` declarations in a file. */
function errorClasses(tokens: Token[]): Set<string> {
  const names = new Set<string>()
  for (const [index, token] of tokens.entries()) {
    const name = tokens[index + 1]
    const parent = tokens[index + 3]
    if (isIdentifier(token, 'class') && name?.type === 'identifier' && isIdentifier(tokens[index + 2], 'extends') && parent?.type === 'identifier' && parent.value.endsWith('Error')) {
      names.add(name.value)
    }
  }
  return names
}

/** The relative `import ... from` and `export ... from` statements of a file, resolved to files. */
function moduleStatements(source: Source): ModuleStatement[] {
  const statements: ModuleStatement[] = []
  const { tokens } = source
  for (const [index, token] of tokens.entries()) {
    const statement = staticStatement(tokens, index)
    if (statement === null || !statement.specifier.startsWith('.')) continue
    const { isImport, end } = statement
    const target = path.resolve(path.dirname(source.absolute), statement.specifier)
    const body = tokens.slice(index + 1, end)
    if (body.some((part) => isPunctuation(part, '*'))) {
      statements.push(isImport ? { kind: 'import', line: token.line, target, names: 'all' } : { kind: 'reexport', line: token.line, target, names: 'all' })
      continue
    }
    const pairs: { local: string; exported: string }[] = []
    for (let at = 0; at < body.length; at += 1) {
      const name = body[at]
      // A string-named binding names the export too (review P3-E).
      if (name === undefined || (name.type !== 'identifier' && name.type !== 'string')) continue
      if (name.type === 'identifier' && ['type', 'as', 'from'].includes(name.value)) continue
      if (isIdentifier(body[at - 1], 'as')) continue
      const renamed = isIdentifier(body[at + 1], 'as') ? body[at + 2] : undefined
      const exported = renamed?.type === 'identifier' || renamed?.type === 'string' ? renamed.value : name.value
      pairs.push({ local: name.value, exported })
    }
    statements.push(isImport ? { kind: 'import', line: token.line, target, names: pairs.map((pair) => pair.local) } : { kind: 'reexport', line: token.line, target, names: pairs })
  }
  return statements
}

/**
 * Exports no other src/ file imports (review S-17). A use is an import of that binding, followed
 * through re-exports; a face's export counts only when imported from outside the face's directory.
 * Tests do not count: an export only a test uses is code nothing runs.
 */
function unusedExports(sources: Source[], exporters: Source[], everyone: Source[], srcDir: string, policy: StandardsPolicy): StandardsViolation[] {
  const byFile = new Map(sources.map((source) => [source.absolute, source]))
  const statements = new Map(sources.map((source) => [source.absolute, moduleStatements(source)]))
  const used = new Set<string>()
  const pending: { file: string; name: string }[] = []
  const marked = new Set<string>()
  const markAll = (file: string): void => {
    const target = byFile.get(file)
    if (target === undefined || marked.has(file)) return
    marked.add(file)
    for (const { name } of exportedNames(target.tokens)) pending.push({ file, name })
    for (const statement of statements.get(file) ?? []) {
      if (statement.kind === 'reexport' && statement.names === 'all') markAll(statement.target)
    }
  }
  for (const importer of sources) {
    for (const statement of statements.get(importer.absolute) ?? []) {
      if (statement.kind !== 'import') continue
      const isFace = policy.isFace(statement.target, srcDir)
      if (isFace && importer.absolute.startsWith(path.dirname(statement.target) + path.sep)) continue
      if (statement.names === 'all') markAll(statement.target)
      else for (const name of statement.names) pending.push({ file: statement.target, name })
    }
  }
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const key = `${next.file}\0${next.name}`
    if (used.has(key)) continue
    used.add(key)
    for (const statement of statements.get(next.file) ?? []) {
      if (statement.kind !== 'reexport') continue
      if (statement.names === 'all') pending.push({ file: statement.target, name: next.name })
      else {
        for (const pair of statement.names) {
          if (pair.exported === next.name) pending.push({ file: statement.target, name: pair.local })
        }
      }
    }
  }
  const violations: StandardsViolation[] = []
  for (const source of exporters) {
    const isFace = policy.isFace(source.absolute, srcDir)
    for (const { name, line } of exportedNames(source.tokens)) {
      if (used.has(`${source.absolute}\0${name}`)) continue
      // A thrown error's class is how callers and tests recognise the failure: it is API even when
      // only a test names it.
      // Review N-d: the exemption needs at least one reference somewhere (src/ or tests).
      if (errorClasses(source.tokens).has(name) && everyone.some((other) => other !== source && other.tokens.some((token) => token.type === 'identifier' && token.value === name))) continue
      violations.push({
        rule: 'G8-unused-export',
        file: source.file,
        line,
        message: isFace
          ? `\`${name}\` is exported by a face but imported by nothing outside it`
          : `\`${name}\` is exported but no other ${policy.sourceLabel}/ file imports it`,
      })
    }
  }
  return violations
}

/** A test's imports and re-exports that reach the composition entry's flow log writer. */
function flowLogWriterImports(source: Source, srcDir: string, policy: StandardsPolicy): StandardsViolation[] {
  return moduleStatements(source)
    .filter(statement => policy.reachesWriter(statement, srcDir))
    .map(statement => ({ rule: 'G8-flow-log-writer', file: source.file, line: statement.line, message: policy.writerAdvice }))
}

/**
 * The values a non-relative import or re-export binds, by their exported name; null for `*` or a
 * default. Types are left out: they are erased and can write nothing.
 */
function namedImports(body: Token[]): string[] | null {
  // The body runs from after `import`/`export` to the specifier, so it ends with `from`.
  const named = isIdentifier(body[body.length - 1], 'from') ? body.slice(0, -1) : body
  // As imports.ts reads it: `type` starts a type-only import only before `{`, `*` or a name other
  // than `from`; `import type, { x }` and `import type from` bind a default named type (review N2).
  const after = named[1]
  if (isIdentifier(named[0], 'type') && (isPunctuation(after, '{') || isPunctuation(after, '*') || (after?.type === 'identifier' && after.value !== 'from'))) return []
  const parts = named
  if (parts.length === 0) return []
  if (!isPunctuation(parts[0], '{') || parts.some((part) => isPunctuation(part, '*'))) return null
  const close = closing(parts, 0, '{', '}')
  if (close < 0 || close !== parts.length - 1) return null
  // `{ 'writeFileSync' as write }` names a value by a string (review P2-A): refused, not read.
  if (parts.slice(1, close).some((part) => part.type === 'string')) return null
  const names: string[] = []
  // `{ a, type b, c as d }`: the imported values are a and c; the type b and the alias d are not.
  for (let at = 1; at < close; at += 1) {
    const name = parts[at]
    if (name?.type !== 'identifier' || isIdentifier(parts[at - 1], 'as') || isIdentifier(parts[at - 1], 'type')) continue
    if (name.value === 'as' || (name.value === 'type' && parts[at + 1]?.type === 'identifier')) continue
    names.push(name.value)
  }
  return names
}

/**
 * Rule 5: the lines where a binding is used other than as a call that starts its line (`name(`),
 * skipping its import and property names (`t.name`, but not a spread `...name`). Starting the line
 * keeps out `{ ...test }` and a tagged template `${test}${(0)}` (review P2-J, P3-J1).
 */
function bindingNotCalled(source: Source, name: string, importAt: number): number[] {
  const { tokens } = source
  const isProperty = (at: number): boolean => isPunctuation(tokens[at - 1], '.') && !isPunctuation(tokens[at - 2], '.')
  const startsLine = (at: number): boolean => at === 0 || (tokens[at - 1]?.line ?? 0) < (tokens[at]?.line ?? 0)
  return tokens
    .map((token, at) => ({ token, at }))
    .filter(({ token, at }) => at !== importAt && isIdentifier(token, name) && !isProperty(at))
    .filter(({ at }) => !startsLine(at) || !isPunctuation(tokens[at + 1], '('))
    .map(({ token }) => token.line)
}

/** Rule 5: a test's built-in imports, dynamic imports and uses of process, globalThis or require (review R1). */
function testBuiltins(source: Source, dirs: TestDirs, policy: StandardsPolicy): StandardsViolation[] {
  const violations: StandardsViolation[] = []
  const relative = path.relative(dirs.testDir, source.absolute).split(path.sep).join('/')
  const fail = (line: number, message: string): void => {
    violations.push({ rule: 'G8-test-reads-only', file: source.file, line, message: `${message}: a test that can write files can write the flow log itself` })
  }
  const { tokens } = source
  for (const [index, token] of tokens.entries()) {
    if (token.type === 'identifier' && TEST_GLOBALS.has(token.value)) fail(token.line, `a test may not use ${token.value}`)
    // The verifier's declarations name the built-ins a test may use; a test's own declaration could add
    // node:test's run(), which runs any file (review P2-D).
    if (isIdentifier(token, 'declare') && tokens[index + 1]?.type === 'identifier') fail(token.line, 'a test may not declare types for a module or global')
    if (isIdentifier(token, 'import') && isPunctuation(tokens[index + 1], '(')) fail(token.line, 'a test may not use a dynamic import()')
    const statement = staticStatement(tokens, index)
    if (statement === null) {
      // An import G8 cannot read is refused, not skipped: it could reach anything (review P2-C).
      if (isIdentifier(token, 'import') && !isPunctuation(tokens[index + 1], '(') && !isPunctuation(tokens[index + 1], '.')) {
        fail(token.line, 'a test import G8 cannot read')
      }
      continue
    }
    const { end, specifier } = statement
    if (specifier.startsWith('.')) {
      // Node decodes `%2e%2e` to `..`, so only a plainly spelled path is read as written (review P3-1).
      if (!RELATIVE_SPECIFIER.test(specifier)) {
        fail(token.line, `a test's relative import is spelled with letters, digits, '.', '_', '-' and '/' only`)
        continue
      }
      // A file G8 does not read could write the log for the test (review N1).
      const target = path.resolve(path.dirname(source.absolute), specifier)
      if (!within(target, dirs.srcDir) && !within(target, dirs.testDir) && !policy.permitsTool(target, dirs.base)) {
        fail(token.line, policy.relativeAdvice)
      }
      continue
    }
    if (!policy.permitsBuiltin(specifier)) {
      fail(token.line, `a test may not import ${specifier}`)
      continue
    }
    if (specifier === 'node:test') {
      const body = tokens.slice(index + 1, end)
      const binding = body[0]
      if (!statement.isImport || body.length !== 2 || binding?.type !== 'identifier' || !isIdentifier(body[1], 'from')) {
        fail(token.line, "a test imports node:test's default `test` only (review P2-D)")
        continue
      }
      // node:test's default export also carries run(), which runs any file: the binding may only be
      // called, `test(...)`, never read, cast or passed on (review P2-H).
      violations.push(...bindingNotCalled(source, binding.value, index + 1).map((line) => ({ rule: 'G8-test-reads-only', file: source.file, line, message: `a test may only call \`${binding.value}(...)\` from node:test (review P2-H): a test that can write files can write the flow log itself` })))
      continue
    }
    if (specifier !== 'node:fs') continue
    const names = namedImports(tokens.slice(index + 1, end))
    if (names === null) {
      fail(token.line, 'a test must import node:fs by name')
      continue
    }
    for (const name of names.filter((imported) => !policy.permitsFs(relative, imported))) {
      fail(token.line, `a test may not import ${name} from node:fs`)
    }
  }
  return violations
}

/** Both policies use the same tokenizer, export traversal and finding order. */
export function bindStandards(policy: StandardsPolicy) {
  return function checkStandards(srcDir: string, testDir: string, base: string): StandardsViolation[] {
    let src: Source[]
    let tests: Source[]
    try {
      src = load(srcDir, base, false)
      tests = load(testDir, base, true)
    } catch (error) {
      return [{ rule: 'G8-scan', ...scanFailure(error, base) }]
    }
    const relativeSource = path.relative(base, srcDir)
    const exporters = src.filter(source => !policy.isEntry(source.file, relativeSource))
    const testDirs = { srcDir: path.resolve(srcDir), testDir: path.resolve(testDir), base }
    return [
      ...src.flatMap(castsWithoutReason),
      ...unusedExports(src, exporters, [...src, ...tests], srcDir, policy),
      ...tests.flatMap(assertionsInsideIf),
      ...tests.flatMap((source) => flowLogWriterImports(source, srcDir, policy)),
      ...tests.flatMap((source) => testBuiltins(source, testDirs, policy)),
      ...unreadTestEntries(testDir, base),
    ].sort((a, b) => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1))
  }
}

/** A single face basename is a repository-wide convention, including in unfamiliar fixture trees. */
export function configuredStandards(config: LibraryConfig) {
  const { composition, kernel, domains } = config.modules
  const entry = composition.nodeEntry
  const writer = config.node.bindings.flowWriter
  const faceName = kernel.nodeFace
  const uniformFaces = domains.every(({ nodeFace, layout }) =>
    nodeFace === faceName && (!('nodeComponentFace' in layout) || layout.nodeComponentFace === faceName))
  const locate = configuredLayout(config)
  const { tools, support, supportExtra, builtins, readers } = config.node.tests
  const sourceLabel = path.basename(config.roots.nodeSource)
  const testLabel = path.basename(config.roots.nodeTests)
  const allowedBuiltins = new Set(builtins)
  const allowedReaders = new Set(readers)
  const supportOperations = new Set(supportExtra)
  const allowedTools = new Set(tools)
  const locations = tools.length ? `${sourceLabel}/, ${testLabel}/ or ${tools.join(', ')}` : `${sourceLabel}/ or ${testLabel}/`
  return bindStandards({
    sourceLabel,
    isEntry: (file, src) => path.relative(src, file) === entry,
    isFace(file, srcDir) {
      if (uniformFaces) return path.basename(file) === faceName
      const role = locate(file, srcDir)?.role
      return role === 'face' || role === 'root'
    },
    reachesWriter(statement, srcDir) {
      if (path.relative(srcDir, statement.target) !== entry) return false
      const names = statement.names
      if (names === 'all') return true
      return names.some(name => (typeof name === 'string' ? name : name.local) === writer)
    },
    writerAdvice: `a test may not import ${entry}'s flow log writer (\`${writer}\`, or ${entry} with \`*\`): the recorder, not the test, writes the evidence`,
    permitsBuiltin: specifier => allowedBuiltins.has(specifier),
    permitsFs: (file, name) => allowedReaders.has(name) || (file === support && supportOperations.has(name)),
    permitsTool: (target, base) => allowedTools.has(path.relative(base, target).split(path.sep).join('/')),
    relativeAdvice: `a test may import a relative file only from ${locations}`,
  })
}
