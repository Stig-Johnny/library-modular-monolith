// The .NET build-file gate (dotnet-sdk-review.md C8; nuget-mstest-sqlite-review.md 6.1.7 and 6.2.5; decisions
// D30 and D31). The check runs it before any dotnet command, in the worker VM and in CI. It reads text only:
// nothing in apps/dotnet runs. The VM checks the same build files again, on the copy it builds, against its own
// root-owned SHA-256 pins, and scans the built assemblies; this gate tells the worker why, in words, before a
// build starts.
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

export type BuildFileViolation = { file: string; line: number; message: string }

/**
 * The protected build files of apps/dotnet (ADR 0005) and their SHA-256. Only the lead changes a build file,
 * and changes this table and the VM's pins with it.
 */
export const PINNED_BUILD_FILES: Readonly<Record<string, string>> = {
  '.editorconfig': 'ee5aaee531e04c8491bcca276ed39f2db6eca3e268557eec25610f831a03abc6',
  '.gitignore': '9803669bc56e5a54f73283f83918ffd6303770f5d3705b6d6323ae64a525a75c',
  'Directory.Build.props': '4ec51d3db63052a1c2d87f06e825ba3d97762d2eff09b45bba8bd9ebe36cb5f4',
  'Directory.Build.targets': '8208e7faffddf8c5b8f9003c8e2b09fd426e4e3aed06f10ddf7f26c4cd418670',
  'NuGet.Config': '3542105b47cbe4788fca8d28d15641e84e2ba209f8c9624313ac038e96369a51',
  'global.json': '1611fd8a78391a91ae11893b73f5eb4ab1ba64787a6d492d025a2ca5767de380',
  'src/Library/Library.csproj': '9111b7b2ab99a6c694150d2c1f525b22cde2f6b54e03b9a2ee98098dd8282fbf',
  'src/Library/packages.lock.json': '228997362029bdc560dc4b8f4ae1da72f838de2e535c2cda750492ac94e8df82',
  'tests/Library.Tests/Library.Tests.csproj': '9df1e51ea54ebf1f9f317ec4a96fbb74590dbf338bbf583cead9a34ee34dce4c',
  'tests/Library.Tests/Program.cs': '5d08dba5ef0cf45c090b277731d94706c96a0ce84317a793696ea807e2e66fd3',
  'tests/Library.Tests/packages.lock.json': 'd5e288d189fed3387de2c0a0cd822f6384d791da0f50b014bc07ab716463d99c',
}

/** The packages the reviews approved, as `id@version` (nuget-mstest-sqlite-review.md 6.1.1 and 6.2.1). */
const REVIEWED_PACKAGES = new Set([
  'MSTest.TestFramework@4.5.3',
  'MSTest.TestAdapter@4.5.3',
  'Microsoft.Data.Sqlite@10.0.15',
  'SQLitePCLRaw.bundle_e_sqlite3@2.1.14',
])

/** The properties a project file may set (C8's allow-list; the rest are in the pinned Directory.Build.props). */
const PROJECT_PROPERTIES = new Set([
  'OutputType', 'RootNamespace', 'AssemblyName', 'Nullable', 'ImplicitUsings', 'TreatWarningsAsErrors',
  'IsPackable', 'EnableMSTestRunner', 'GenerateTestingPlatformEntryPoint',
])

// The VM refuses these directories in the build copy (check-runner.py dotnet_policy).
const FORBIDDEN_DIRECTORIES = new Set(['bin', 'obj', '.config', 'properties', 'artifacts'])
// Review 4, R35, and review 5, R36: plain ASCII names only, so no name can carry a newline or a switch into a
// compiler response file. JavaScript's `$` without the m flag matches only at the very end.
const SAFE_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/
// nuget-mstest-sqlite-review.md 6.2.5: no SQLite extension loading, anywhere in a C# file (comments included,
// as in the VM).
const EXTENSION_LOADING = /EnableExtensions|LoadExtension|load_extension\s*\(/

function lineAt(text: string, offset: number): number {
  let line = 1
  for (let index = 0; index < offset && index < text.length; index += 1) {
    if (text[index] === '\n') line += 1
  }
  return line
}

function sha256(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

// ---------------------------------------------------------------- C# source (D30)

/**
 * The C# text with every comment, string and character literal blanked, line breaks kept. A literal becomes `0`
 * followed by spaces, so it still counts as one argument. Interpolation holes are blanked with their string:
 * the VM's assembly scan is the complete control.
 */
export function blankLiterals(text: string): string {
  const out: string[] = []
  let index = 0
  const blank = (end: number, keep: string): void => {
    const piece = text.slice(index, end)
    out.push(keep + piece.slice(keep.length).replace(/[^\n]/g, ' '))
    index = end
  }
  while (index < text.length) {
    const rest = text.slice(index, index + 3)
    if (rest.startsWith('//')) {
      const end = text.indexOf('\n', index)
      blank(end === -1 ? text.length : end, '')
      continue
    }
    if (rest.startsWith('/*')) {
      const end = text.indexOf('*/', index + 2)
      blank(end === -1 ? text.length : end + 2, '')
      continue
    }
    const prefix = /^[$@]*(?=")/.exec(text.slice(index, index + 12))
    const previous = index > 0 ? (text[index - 1] ?? '') : ''
    if (prefix !== null && !/[A-Za-z0-9_]/.test(previous)) {
      blank(stringEnd(text, index + prefix[0].length, prefix[0].includes('@')), '0')
      continue
    }
    if (text[index] === "'" && !/[A-Za-z0-9_]/.test(previous)) {
      const match = /^'(?:\\.[^']*|[^'\\\n])'/.exec(text.slice(index, index + 12))
      if (match !== null) {
        blank(index + match[0].length, '0')
        continue
      }
    }
    out.push(text[index] ?? '')
    index += 1
  }
  return out.join('')
}

/** The end of the string literal whose first quote is at `quote`. */
function stringEnd(text: string, quote: number, verbatim: boolean): number {
  let quotes = 0
  while (text[quote + quotes] === '"') quotes += 1
  if (quotes >= 3) {
    const close = text.indexOf('"'.repeat(quotes), quote + quotes)
    return close === -1 ? text.length : close + quotes
  }
  if (quotes === 2 && !verbatim) return quote + 2
  let index = quote + 1
  while (index < text.length) {
    const char = text[index]
    if (verbatim) {
      if (char === '"' && text[index + 1] === '"') index += 2
      else if (char === '"') return index + 1
      else index += 1
    } else if (char === '\\') {
      index += 2
    } else if (char === '"' || char === '\n') {
      return index + 1
    } else {
      index += 1
    }
  }
  return text.length
}

type CsToken = { value: string; offset: number; word: boolean }

const PUNCTUATION = ['??=', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=',
  '%=', '&=', '|=', '^=', '::', '..', '->']

function csTokens(code: string): CsToken[] {
  const tokens: CsToken[] = []
  const pattern = /\s+|([A-Za-z_][A-Za-z0-9_]*|[0-9][A-Za-z0-9_.]*)|./gy
  for (let match = pattern.exec(code); match !== null; match = pattern.exec(code)) {
    const value = match[0]
    if (/^\s/.test(value)) continue
    if (match[1] !== undefined) {
      tokens.push({ value, offset: match.index, word: true })
      continue
    }
    const longer = PUNCTUATION.find((symbol) => code.startsWith(symbol, match.index))
    if (longer !== undefined) pattern.lastIndex = match.index + longer.length
    tokens.push({ value: longer ?? value, offset: match.index, word: false })
  }
  return tokens
}

/** The index of the token that closes the bracket at `open`, or -1. */
function closing(tokens: CsToken[], open: number): number {
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' }
  const stack: string[] = []
  for (let index = open; index < tokens.length; index += 1) {
    const value = tokens[index]?.value ?? ''
    const close = pairs[value]
    if (close !== undefined) stack.push(close)
    else if (value === stack[stack.length - 1]) {
      stack.pop()
      if (stack.length === 0) return index
    }
  }
  return -1
}

// A `[` after one of these starts an expression: a collection expression. After a name, `)` or `]` it is an
// element access or an array type; after `{`, `;` or `}` it is an attribute.
const EXPRESSION_START = new Set(['=', '=>', '(', ',', '?', ':', '??', 'return', 'in', '+=', '??='])

function isCollectionExpression(tokens: CsToken[], index: number): boolean {
  const previous = tokens[index - 1]
  const bracket = tokens[index]
  if (previous === undefined || bracket === undefined || !EXPRESSION_START.has(previous.value)) return false
  // `a?[0]` is a null-conditional element access, not a conditional followed by a collection.
  const beforeQuestion = tokens[index - 2]
  if (previous.value === '?' && previous.offset + 1 === bracket.offset && beforeQuestion !== undefined
      && (beforeQuestion.word || beforeQuestion.value === ')' || beforeQuestion.value === ']')) return false
  const end = closing(tokens, index)
  const next = end === -1 ? undefined : tokens[end + 1]
  // `[] => 0` is a list pattern in a switch arm; `, ["b"] = 2` is an index initializer.
  if (next?.value === '=>' || next?.value === '=') return false
  // `([NotNull] string x` and `, [A][B] int y` are attributes on a parameter.
  if ((previous.value === '(' || previous.value === ',') && next !== undefined && (next.word || next.value === '['))
    return false
  return true
}

/**
 * Calls that bind to a `params ReadOnlySpan<T>` overload once they pass more loose arguments than the
 * method's fixed overloads take (the .NET 9 overloads, still in .NET 10). The list is the common ones, not all.
 */
const PARAMS_SPAN_CALLS: ReadonlyArray<{ owner: string[]; name: string; from: number; instead: string }> = [
  { owner: ['string', 'String'], name: 'Join', from: 3, instead: 'pass one array: string.Join(", ", new[] { a, b })' },
  { owner: ['string', 'String'], name: 'Concat', from: 5, instead: 'use interpolation or pass one array' },
  { owner: ['Path'], name: 'Combine', from: 5, instead: 'pass one array, or combine in two steps' },
  { owner: ['Path'], name: 'Join', from: 5, instead: 'pass one array, or join in two steps' },
  { owner: ['Task'], name: 'WhenAll', from: 2, instead: 'pass one array: Task.WhenAll(new[] { a, b })' },
  { owner: ['Task'], name: 'WhenAny', from: 2, instead: 'pass one array: Task.WhenAny(new[] { a, b })' },
]

function argumentCount(tokens: CsToken[], open: number): number {
  const end = closing(tokens, open)
  if (end === -1 || end === open + 1) return 0
  let count = 1
  let depth = 0
  for (let index = open + 1; index < end; index += 1) {
    const value = tokens[index]?.value
    if (value === '(' || value === '[' || value === '{') depth += 1
    else if (value === ')' || value === ']' || value === '}') depth -= 1
    else if (value === ',' && depth === 0) count += 1
  }
  return count
}

const STRICT = 'the VM\'s strict assembly scan refuses MemoryMarshal, Unsafe and CollectionsMarshal (D30)'

/** D30 and 6.2.5 on one C# file: each finding with its line and a message the worker can act on. */
export function checkCSharp(text: string): Array<{ line: number; message: string }> {
  const findings: Array<{ offset: number; message: string }> = []
  const loading = EXTENSION_LOADING.exec(text)
  if (loading !== null) {
    findings.push({ offset: loading.index, message: 'SQLite extension loading is banned (nuget-mstest-sqlite-review.md 6.2.5)' })
  }
  const code = blankLiterals(text)
  const tokens = csTokens(code)
  tokens.forEach((token, index) => {
    const after = tokens[index + 1]
    if (token.word && ['MemoryMarshal', 'Unsafe', 'CollectionsMarshal'].includes(token.value)) {
      findings.push({ offset: token.offset, message: `${token.value}: ${STRICT}` })
    } else if (token.value === 'unsafe') {
      findings.push({ offset: token.offset, message: 'unsafe code is refused: the VM refuses UnverifiableCodeAttribute (D30)' })
    } else if (token.value === 'InlineArray' || token.value === 'InlineArrayAttribute') {
      findings.push({ offset: token.offset, message: `[InlineArray] types are lowered with Unsafe: ${STRICT}` })
    } else if (token.value === 'params' && after !== undefined && (after.value === 'Span' || after.value === 'ReadOnlySpan')) {
      findings.push({ offset: token.offset, message: `a params span parameter: callers are lowered with an inline array, and ${STRICT}; take an array` })
    } else if (token.value === '[' && isCollectionExpression(tokens, index)) {
      findings.push({
        offset: token.offset,
        message: `a collection expression: depending on its target type the compiler lowers it with these helpers, and ${STRICT}; write new T[] { ... }, Array.Empty<T>() or new List<T> { ... }`,
      })
    } else if (token.value === '.' && after !== undefined && tokens[index + 2]?.value === '(') {
      const call = PARAMS_SPAN_CALLS.find((entry) => entry.name === after.value && entry.owner.includes(tokens[index - 1]?.value ?? ''))
      if (call !== undefined && argumentCount(tokens, index + 2) >= call.from) {
        findings.push({
          offset: token.offset,
          message: `${tokens[index - 1]?.value}.${call.name} with ${call.from} or more arguments binds to its params ReadOnlySpan overload, and ${STRICT}; ${call.instead}`,
        })
      }
    }
  })
  return findings
    .sort((left, right) => left.offset - right.offset)
    .map((finding) => ({ line: lineAt(text, finding.offset), message: finding.message }))
}

// ---------------------------------------------------------------- project files (C8)

const TAG = /<(\/?)([A-Za-z_][\w.-]*)((?:\s+[A-Za-z_][\w.:-]*\s*=\s*"[^"<>]*")*)\s*(\/?)>/y
const ATTRIBUTE = /([A-Za-z_][\w.:-]*)\s*=\s*"([^"<>]*)"/g

function attributesOf(source: string): Map<string, string> {
  const attributes = new Map<string, string>()
  for (const match of source.matchAll(ATTRIBUTE)) attributes.set(match[1] ?? '', match[2] ?? '')
  return attributes
}

function sameKeys(attributes: Map<string, string>, keys: string[]): boolean {
  return attributes.size === keys.length && keys.every((key) => attributes.has(key))
}

/** What C8 rejects in one element, or null. `parent` is the enclosing element's name. */
function elementProblem(
  name: string,
  parent: string | undefined,
  attributes: Map<string, string>,
  referenceOk: (include: string) => boolean,
): string | null {
  if (name === 'Project') {
    return parent === undefined && sameKeys(attributes, ['Sdk']) && attributes.get('Sdk') === 'Microsoft.NET.Sdk'
      ? null : 'a project is <Project Sdk="Microsoft.NET.Sdk"> with no other attribute'
  }
  if (name === 'PropertyGroup' || name === 'ItemGroup') {
    return parent === 'Project' && attributes.size === 0 ? null : `<${name}> only directly in <Project>, with no attributes (no Condition)`
  }
  if (parent === 'PropertyGroup') {
    return PROJECT_PROPERTIES.has(name) && attributes.size === 0 ? null : `property <${name}> is not on the allow-list (C8)`
  }
  if (parent === 'ItemGroup' && name === 'PackageReference') {
    const id = `${attributes.get('Include') ?? ''}@${attributes.get('Version') ?? ''}`
    return sameKeys(attributes, ['Include', 'Version']) && REVIEWED_PACKAGES.has(id)
      ? null : `package ${id} is not a reviewed package at its reviewed version`
  }
  if (parent === 'ItemGroup' && name === 'ProjectReference') {
    return sameKeys(attributes, ['Include']) && referenceOk(attributes.get('Include') ?? '')
      ? null : 'a ProjectReference names a pinned .csproj inside apps/dotnet'
  }
  return `<${name}> is not allowed in a project file (C8)`
}

/** C8's allow-list on one project file. `referenceOk` says whether a ProjectReference path is acceptable. */
export function checkProject(text: string, referenceOk: (include: string) => boolean): Array<{ line: number; message: string }> {
  const findings: Array<{ line: number; message: string }> = []
  const source = text.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, ' '))
  const expansion = /\$\(|@\(|%\(/.exec(source)
  if (expansion !== null) {
    findings.push({ line: lineAt(source, expansion.index), message: 'no property functions or $(...), @(...), %(...) expansions in a project file (C8)' })
  }
  const stack: string[] = []
  let index = 0
  while (index < source.length) {
    TAG.lastIndex = index
    const tag = source[index] === '<' ? TAG.exec(source) : null
    if (tag === null) {
      const next = source.indexOf('<', index + 1)
      const end = next === -1 ? source.length : next
      const textOnly = source.slice(index, end)
      // Text only as a property's value: inside an element whose parent is a PropertyGroup.
      if (source[index] === '<' || (textOnly.trim() !== '' && stack[stack.length - 2] !== 'PropertyGroup')) {
        findings.push({ line: lineAt(source, index), message: 'not plain MSBuild XML (C8)' })
        return findings
      }
      index = end
      continue
    }
    const name = tag[2] ?? ''
    if (tag[1] === '/') {
      if (stack.pop() !== name) {
        findings.push({ line: lineAt(source, index), message: `unbalanced </${name}>` })
        return findings
      }
    } else {
      const problem = elementProblem(name, stack[stack.length - 1], attributesOf(tag[3] ?? ''), referenceOk)
      if (problem !== null) findings.push({ line: lineAt(source, index), message: problem })
      if (tag[4] !== '/') stack.push(name)
    }
    index += tag[0].length
  }
  if (stack.length > 0) findings.push({ line: lineAt(source, source.length), message: `<${stack[stack.length - 1]}> is never closed` })
  return findings
}

// ---------------------------------------------------------------- the tree

function isPinned(pins: Readonly<Record<string, string>>, file: string): boolean {
  return Object.hasOwn(pins, file)
}

function walk(root: string, relative: string, files: string[], violations: BuildFileViolation[], pins: Readonly<Record<string, string>>): void {
  for (const entry of readdirSync(path.join(root, relative), { withFileTypes: true })) {
    const rel = relative === '' ? entry.name : `${relative}/${entry.name}`
    const stats = lstatSync(path.join(root, rel))
    if (!SAFE_NAME.test(entry.name) && !isPinned(pins, rel)) {
      violations.push({
        file: rel,
        line: 1,
        message: entry.name.startsWith('.')
          ? 'the only dotfiles in apps/dotnet are the pinned .editorconfig and .gitignore (D31)'
          : 'name not allowed: only A-Z a-z 0-9 _ . - (the VM refuses others, review R35)',
      })
    } else if (stats.isSymbolicLink() || !(stats.isFile() || stats.isDirectory())) {
      violations.push({ file: rel, line: 1, message: 'not a regular file or directory' })
    } else if (stats.isDirectory()) {
      if (FORBIDDEN_DIRECTORIES.has(entry.name.toLowerCase())) {
        violations.push({ file: rel, line: 1, message: 'this directory is not allowed in apps/dotnet (build output or tool settings)' })
      } else {
        walk(root, rel, files, violations, pins)
      }
    } else {
      files.push(rel)
    }
  }
}

/** `include` (relative to the file `from`, both inside the tree) as a tree path, or null if it leaves the tree. */
function insideTree(from: string, include: string): string | null {
  const parts = from.split('/').slice(0, -1)
  for (const part of include.replaceAll('\\', '/').split('/')) {
    if (part === '..') {
      if (parts.pop() === undefined) return null
    } else if (part !== '.' && part !== '') {
      parts.push(part)
    }
  }
  return parts.join('/')
}

/** Every violation in the .NET tree at `root`, against the pinned build files `pins` (path -> SHA-256). */
export function checkDotnetTree(root: string, pins: Readonly<Record<string, string>>): BuildFileViolation[] {
  const violations: BuildFileViolation[] = []
  const files: string[] = []
  walk(root, '', files, violations, pins)
  const present = new Set(files)
  for (const pinned of Object.keys(pins)) {
    if (!present.has(pinned)) violations.push({ file: pinned, line: 1, message: 'a pinned build file is missing' })
  }
  const referenceOk = (from: string) => (include: string): boolean => {
    const target = insideTree(from, include)
    return target !== null && target.endsWith('.csproj') && isPinned(pins, target)
  }
  for (const file of files) {
    const full = path.join(root, file)
    if (isPinned(pins, file)) {
      if (sha256(full) !== pins[file]) {
        violations.push({
          file,
          line: 1,
          message: 'a protected build file (ADR 0005) differs from its pinned SHA-256: only the lead changes it, with tools/verify/dotnet-build-files.ts and the VM pins',
        })
      }
      if (file.endsWith('.csproj')) {
        for (const finding of checkProject(readFileSync(full, 'utf8'), referenceOk(file))) violations.push({ file, ...finding })
      }
    } else if (!/\.(cs|md)$/.test(file)) {
      violations.push({ file, line: 1, message: 'only the pinned build files, C# sources (.cs) and Markdown (.md) may be in apps/dotnet; a new project or build file is the lead\'s, with its pin' })
    }
    if (file.endsWith('.cs')) {
      for (const finding of checkCSharp(readFileSync(full, 'utf8'))) violations.push({ file, ...finding })
    }
  }
  return violations.sort((left, right) => (left.file === right.file ? left.line - right.line : left.file < right.file ? -1 : 1))
}

if (import.meta.main) {
  const tree = path.resolve(import.meta.dirname, '../../apps/dotnet')
  if (!existsSync(tree)) {
    console.log('dotnet build files: apps/dotnet does not exist; nothing to check')
  } else {
    const violations = checkDotnetTree(tree, PINNED_BUILD_FILES)
    for (const violation of violations) console.log(`apps/dotnet/${violation.file}:${violation.line}: ${violation.message}`)
    console.log(`dotnet build files: ${violations.length} violation(s)`)
    process.exitCode = violations.length > 0 ? 1 : 0
  }
}
