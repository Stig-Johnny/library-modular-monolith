// The .NET build-file gate (dotnet-sdk-review.md C8; nuget-mstest-sqlite-review.md 6.1.7 and 6.2.5; decisions
// D30 and D31). The check runs it before any dotnet command, in the worker VM and in CI. It reads text only:
// nothing in apps/dotnet runs. The VM checks the same build files again, on the copy it builds, against its own
// root-owned SHA-256 pins, and scans the built assemblies; this gate tells the worker why, in words, before a
// build starts.
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

/** `rule` is the id in tools/verify/rules.ts (D52). */
export type BuildFileViolation = { rule: string; file: string; line: number; message: string }

/** A finding in one file's text, at its offset; the checks return it at its line. */
type Finding = { offset: number; rule: string; message: string }
type LineFinding = { line: number; rule: string; message: string }

/**
 * The protected build files of apps/dotnet (ADR 0005) and their SHA-256. Only the lead changes a build file,
 * and changes this table and the VM's pins with it.
 */
export const PINNED_BUILD_FILES: Readonly<Record<string, string>> = {
  '.editorconfig': 'ee5aaee531e04c8491bcca276ed39f2db6eca3e268557eec25610f831a03abc6',
  '.gitignore': '9803669bc56e5a54f73283f83918ffd6303770f5d3705b6d6323ae64a525a75c',
  'Directory.Build.props': '49b4ab3428cc5e4b5994a87b90f445a01c7040618f9fb389c9cedc205548a7a2',
  'Directory.Build.targets': '8208e7faffddf8c5b8f9003c8e2b09fd426e4e3aed06f10ddf7f26c4cd418670',
  'global.json': '1611fd8a78391a91ae11893b73f5eb4ab1ba64787a6d492d025a2ca5767de380',
  'NuGet.Config': '3542105b47cbe4788fca8d28d15641e84e2ba209f8c9624313ac038e96369a51',
  'src/Library.Catalogue/Library.Catalogue.csproj': '4ac76b64af27af0ef3f887a161c39067f8c036bf3bd8ca78a2686a00524d533b',
  'src/Library.Catalogue/packages.lock.json': 'c5abb15efae8c8d507f9f24e0d2ee0639340c337922244c785fa578a4ff88c74',
  'src/Library.Commons/Library.Commons.csproj': '82c4881825ad2a383530c5a7cc6a1873d2ec03ebd88adc52e656028a5d2fa744',
  'src/Library.Commons/packages.lock.json': '228997362029bdc560dc4b8f4ae1da72f838de2e535c2cda750492ac94e8df82',
  'src/Library.Lending/Library.Lending.csproj': '58c3e7b9123e378789bab22d52e19962eacdb1572f826b4c069116b871eb6b8c',
  'src/Library.Lending/packages.lock.json': '0b76e3eab49b1aa47a3acbb8e5b283c3262aa97c7af76d2205ea1d4383ce2ece',
  'src/Library/Library.csproj': '7c89181714851e3720e79f02b33d224cf096dd995415478d74ecdca17d532197',
  'src/Library/packages.lock.json': 'f1394bd6df520799691feef7424604f5b128f17af6065ba765a4ac6c3c3bc92f',
  'tests/Library.Tests/Library.Tests.csproj': '9df1e51ea54ebf1f9f317ec4a96fbb74590dbf338bbf583cead9a34ee34dce4c',
  'tests/Library.Tests/packages.lock.json': 'b3557dd919d07c2611569626b52eb8a0c9e0c0e3365b4dfae03d1c4a62f5289d',
  'tests/Library.Tests/Program.cs': '5d08dba5ef0cf45c090b277731d94706c96a0ce84317a793696ea807e2e66fd3',
}

/** The packages the reviews approved, as `id@version` (nuget-mstest-sqlite-review.md 6.1.1 and 6.2.1). */
const REVIEWED_PACKAGES = new Set([
  'MSTest.TestFramework@4.5.3',
  'MSTest.TestAdapter@4.5.3',
  'Microsoft.Data.Sqlite@10.0.15',
  'SQLitePCLRaw.bundle_e_sqlite3@2.1.14',
])

/**
 * The 15 reviewed packages (9 for MSTest, 6 for Microsoft.Data.Sqlite) as `id@version` and their lock-file
 * contentHash: NuGet's SHA-512 (base64) of the package without its `.signature.p7s` entry, which is not the
 * registry's whole-file SHA-512 in nuget-mstest-sqlite-review.md section 2. The lead computed these from the
 * 15 hash-checked feed files with a script of their own and they equal what NuGet wrote in the worker VM
 * (#50, review F2). Every package a lock file lists must be one of these, with this hash (6.1.2, 6.2.2).
 */
const REVIEWED_CONTENT: ReadonlyMap<string, string> = new Map(([
  ['Microsoft.ApplicationInsights', '2.23.0', 'nWArUZTdU7iqZLycLKWe0TDms48KKGE6pONH2terYNa8REXiqixrMOkf1sk5DHGMaUTqONU2YkS4SAXBhLStgw=='],
  ['Microsoft.Data.Sqlite', '10.0.15', 'PtnNCUloQOLAXhB09id+0CL2c9yd+9/wi0QHCHPa+zrTKEJTdu07jlUgblFjorYhKnwcHN1VS0z75jN8vFruuQ=='],
  ['Microsoft.Data.Sqlite.Core', '10.0.15', 'mjDz/zleAF78J1KRN9FludN2bzbsMWoXYSLVcawADle7RBhZYpFZYivGRvbvlH/RtXT/gjO0yhG99tzdFiET+A=='],
  ['Microsoft.Testing.Extensions.Telemetry', '2.5.3', '5BGGnfS4MRiftGjOhq7WAJqwf6NIpR8WbHidSFzxoJLMzLwERLDPsWO56VNeuKdhmwPrSSNrlNIXiRj40AeXTQ=='],
  ['Microsoft.Testing.Extensions.TrxReport.Abstractions', '2.5.3', 'Z/7g5CX3v4lk60s+QT52PS8SRiu9zNJ7KkICSAOea6UqIzDeGg6blXZO35LF1HKLwa8nITNKKRwHjEFBDBUD4g=='],
  ['Microsoft.Testing.Platform', '2.5.3', 'JG78yapjF3r3GUj5UWv3m6r4L5hhdusumlhSoO+bkUakMW4kAInn4q3ulnNy1tqNLiwfumFoukdd+NVGbC3A7g=='],
  ['Microsoft.Testing.Platform.MSBuild', '2.5.3', 'HmA8NReM+qPtk+CaYVT1WF24r0r0Xs1AXYItMZnjHysmv/5wtWvDamrIE8DCr/gCr4ZjptsmuV0ELoWHwY4l9w=='],
  ['Microsoft.TestPlatform.ObjectModel', '18.10.2', 'UkVMcQm9l0HT+bZ41v8gtqD6U5QedrDLT4JdNLMTIOo3tR8a6YR9lJ6U6nGz1CYIhS4FHrz/dRL2Vpy7tXjmIA=='],
  ['MSTest.Analyzers', '4.5.3', '2d9suQBg9VeZ9pAStOXLz6l7Co9olPnrb6PpMBadiOZ6ggQpDkKxYXV1Z86Z/7xRij/3/QnzmBEUJ5YgtR6WeQ=='],
  ['MSTest.TestAdapter', '4.5.3', 'FQuJKWlMwcrrVObQ0GcD1A0w9QRRiSlYZ1xLo9Rlt4IO2150A9aoQp1XepTsOgpMYB+UUeMgQsl+GCafzbZbEw=='],
  ['MSTest.TestFramework', '4.5.3', 'i3Ghn0z+fjW65MJ+7De1j38SxdqiN17IEFZFsLOsxoMsf/TLgMoU1v9WiXJHc0Erwd3Vf/dON6a2ArAEs4P1xQ=='],
  ['SQLitePCLRaw.bundle_e_sqlite3', '2.1.14', 'Y6K7m+7ODFmGwAC/ApJY3c68Rq4WPgoIj4GOceagaTow5tLzaJwD9invSWzU8bSMTcKOR101a1ZaU0LQ5SoX/Q=='],
  ['SQLitePCLRaw.core', '2.1.14', 'LqyPmc38sTnZGivatrJ918DhnohR4SUg+I+9ps+nYrh3VC1sRakjpbJfiRLHRstRT7O9l+BOP/zser8vw+qPPw=='],
  ['SQLitePCLRaw.lib.e_sqlite3', '2.1.14', 'h32f78UhMGzr3l2kO8t1+qp7ItqfbmyAFTLjBHqL13/kNeKOR6K6FhOQe/gOzlHnUSFAYNUt3JoVPAEjFRIB9g=='],
  ['SQLitePCLRaw.provider.e_sqlite3', '2.1.14', '53lrHTKoz5jCmwUjiiYD/mZUr34XCAk+Cd2T5fBrCGs7zI956cBSouWoX5owO67QA45YlzsWKSUJE/Ajc5h1bQ=='],
] as const).map(([id, version, hash]): [string, string] => [`${id}@${version}`, hash]))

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

export function lineAt(text: string, offset: number): number {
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
    // No look-behind: `return"/*"` starts a string too (review F3).
    const prefix = /^[$@]*(?=")/.exec(text.slice(index, index + 12))
    if (prefix !== null) {
      blank(stringEnd(text, index + prefix[0].length, prefix[0].includes('@')), '0')
      continue
    }
    if (text[index] === "'") {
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
  // A verbatim string is never raw: @ is one escaped quote (review F3).
  if (quotes >= 3 && !verbatim) {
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

export type CsToken = { value: string; offset: number; word: boolean }

const PUNCTUATION = ['??=', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=',
  '%=', '&=', '|=', '^=', '::', '..', '->']

export function csTokens(code: string): CsToken[] {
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

/** Findings in source order, each at its line. */
function byLine(text: string, findings: Finding[]): LineFinding[] {
  return findings
    .sort((left, right) => left.offset - right.offset)
    .map((finding) => ({ line: lineAt(text, finding.offset), rule: finding.rule, message: finding.message }))
}

const STRICT = 'the VM\'s strict assembly scan refuses MemoryMarshal, Unsafe and CollectionsMarshal (D30)'

/** D30 and 6.2.5 on one C# file: each finding with its line, its rule and a message the worker can act on. */
export function checkCSharp(text: string): LineFinding[] {
  const findings: Finding[] = []
  const loading = EXTENSION_LOADING.exec(text)
  if (loading !== null) {
    findings.push({ offset: loading.index, rule: 'CS-sqlite-extension', message: 'SQLite extension loading is banned (nuget-mstest-sqlite-review.md 6.2.5)' })
  }
  const code = blankLiterals(text)
  // Review F4: outside literals a backslash can only be a Unicode escape in a name (M\u0065moryMarshal),
  // which would hide a name from every rule below.
  const escape = code.indexOf('\\')
  if (escape !== -1) {
    findings.push({ offset: escape, rule: 'CS-unsafe', message: 'a Unicode escape outside a string or character literal is not allowed: write the name plainly (D30)' })
  }
  const tokens = csTokens(code)
  tokens.forEach((token, index) => {
    const after = tokens[index + 1]
    if (token.word && ['MemoryMarshal', 'Unsafe', 'CollectionsMarshal'].includes(token.value)) {
      findings.push({ offset: token.offset, rule: 'CS-unsafe', message: `${token.value}: ${STRICT}` })
    } else if (token.value === 'unsafe') {
      findings.push({ offset: token.offset, rule: 'CS-unsafe', message: 'unsafe code is refused: the VM refuses UnverifiableCodeAttribute (D30)' })
    } else if (token.value === 'InlineArray' || token.value === 'InlineArrayAttribute') {
      findings.push({ offset: token.offset, rule: 'CS-unsafe', message: `[InlineArray] types are lowered with Unsafe: ${STRICT}` })
    } else if (token.value === 'params' && after !== undefined && (after.value === 'Span' || after.value === 'ReadOnlySpan')) {
      findings.push({ offset: token.offset, rule: 'CS-params-span', message: `a params span parameter: callers are lowered with an inline array, and ${STRICT}; take an array` })
    } else if (token.value === '[' && isCollectionExpression(tokens, index)) {
      findings.push({
        offset: token.offset,
        rule: 'CS-collection-expressions',
        message: `a collection expression: depending on its target type the compiler lowers it with these helpers, and ${STRICT}; write new T[] { ... }, Array.Empty<T>() or new List<T> { ... }`,
      })
    } else if (token.value === '.' && after !== undefined && tokens[index + 2]?.value === '(') {
      const call = PARAMS_SPAN_CALLS.find((entry) => entry.name === after.value && entry.owner.includes(tokens[index - 1]?.value ?? ''))
      if (call !== undefined && argumentCount(tokens, index + 2) >= call.from) {
        findings.push({
          offset: token.offset,
          rule: 'CS-params-span',
          message: `${tokens[index - 1]?.value}.${call.name} with ${call.from} or more arguments binds to its params ReadOnlySpan overload, and ${STRICT}; ${call.instead}`,
        })
      }
    }
  })
  return byLine(text, findings)
}

// ---------------------------------------------------------------- C# placement (P9-2 reviews)

/**
 * The C# text with comments and the text of every literal blanked, line breaks kept, but the code inside
 * interpolation holes kept as code (P9-2 security review S1: Roslyn accepts any expression in a hole, a
 * statement lambda included). A plain string or character literal becomes `0` and spaces, one operand; an
 * interpolated string keeps its `$` and its holes.
 */
export function codeView(text: string, formats: number[] = []): string {
  const out = text.split('')
  const blank = (from: number, to: number, keep: string): void => {
    for (let index = from; index < to; index += 1) if (out[index] !== '\n') out[index] = ' '
    if (keep !== '' && from < to) out[from] = keep
  }

  // Code from `start` until `stop(index)` holds at a code position; returns that index.
  const code = (start: number, stop: (index: number) => boolean): number => {
    let index = start
    while (index < text.length) {
      if (stop(index)) return index
      if (text.startsWith('//', index)) {
        const end = text.indexOf('\n', index)
        const close = end === -1 ? text.length : end
        blank(index, close, '')
        index = close
        continue
      }
      if (text.startsWith('/*', index)) {
        const end = text.indexOf('*/', index + 2)
        const close = end === -1 ? text.length : end + 2
        blank(index, close, '')
        index = close
        continue
      }
      const prefix = /^[$@]*(?=")/.exec(text.slice(index, index + 12))
      if (prefix !== null) {
        index = literal(index, prefix[0])
        continue
      }
      if (text[index] === "'") {
        const match = /^'(?:\\.[^']*|[^'\\\n])'/.exec(text.slice(index, index + 12))
        if (match !== null) {
          blank(index, index + match[0].length, '0')
          index += match[0].length
          continue
        }
      }
      index += 1
    }
    return index
  }

  // A hole's code up to the `}` that closes it, or the `:` that starts its format clause, at depth 0
  // (security review S15: as Roslyn reads it; `::` is code). Returns the index of that `}` or `:`.
  const hole = (start: number): number => {
    let braces = 0
    let brackets = 0
    return code(start, (index) => {
      const char = text[index]
      if (char === '(' || char === '[') brackets += 1
      else if (char === ')' || char === ']') brackets -= 1
      else if (char === '{') braces += 1
      else if (char === '}') {
        if (braces === 0) return true
        braces -= 1
      } else if (char === ':' && braces === 0 && brackets === 0 && text[index + 1] !== ':' && text[index - 1] !== ':') {
        return true
      }
      return false
    })
  }

  const literal = (at: number, prefix: string): number => {
    const dollars = prefix.split('').filter((char) => char === '$').length
    const verbatim = prefix.includes('@')
    const quote = at + prefix.length
    let quotes = 0
    while (text[quote + quotes] === '"') quotes += 1
    const keep = dollars > 0 ? '$' : '0'
    const raw = quotes >= 3 && !verbatim
    if (!raw && quotes === 2) {
      blank(at, quote + 2, keep)
      return quote + 2
    }
    let index = raw ? quote + quotes : quote + 1
    let textFrom = at
    while (index < text.length) {
      if (raw && text.startsWith('"'.repeat(quotes), index)) {
        blank(textFrom, index + quotes, textFrom === at ? keep : '')
        return index + quotes
      }
      if (!raw && verbatim && text.startsWith('""', index)) {
        index += 2
        continue
      }
      if (!raw && !verbatim && text[index] === '\\') {
        index += 2
        continue
      }
      if (!raw && (text[index] === '"' || (!verbatim && text[index] === '\n'))) {
        blank(textFrom, index + 1, textFrom === at ? keep : '')
        return index + 1
      }
      if (dollars > 0 && text[index] === '{') {
        let run = 0
        while (text[index + run] === '{') run += 1
        const opens = raw ? run >= dollars : run % 2 === 1
        if (!opens) {
          index += run
          continue
        }
        const codeStart = index + run
        blank(textFrom, codeStart, textFrom === at ? keep : '')
        let close = hole(codeStart)
        // The text after the hole starts at its closing `}`, or at the `:` of its format clause.
        textFrom = close
        if (text[close] === ':') {
          // The format clause is text up to the next `}`, as in Roslyn's ScanFormatSpecifier.
          formats.push(close)
          const end = text.indexOf('}', close)
          close = end === -1 ? text.length : end
        }
        let closing = 0
        while (text[close + closing] === '}' && closing < (raw ? dollars : 1)) closing += 1
        index = close + closing
        continue
      }
      index += 1
    }
    blank(textFrom, text.length, textFrom === at ? keep : '')
    return text.length
  }

  code(0, () => false)
  return out.join('')
}

const DEFERRED_WORK = new Set(['async', 'await', 'yield', 'Task', 'ValueTask', 'Lazy', 'Thread', 'ThreadPool',
  'Timer', 'ContinueWith', 'Parallel', 'SynchronizationContext', 'TaskFactory', 'CancellationToken',
  // Security review S28: callbacks that run after Main's last transaction, on its thread or another.
  'AppDomain', 'AppContext', 'ProcessExit', 'UnhandledException', 'CancelKeyPress', 'PosixSignalRegistration'])
// The transaction's own check names the two task types it refuses.
const DEFERRED_WORK_CHECK = 'src/Library.Commons/StatementStores.cs'
// The C# test rule (dotnet-tests.ts, D50) refuses these too, with the other reflection names it adds.
export const REFLECTION: ReadonlySet<string> = new Set(['UnsafeAccessor', 'UnsafeAccessorAttribute', 'Activator', 'BindingFlags', 'InvokeMember',
  'GetField', 'GetFields', 'GetMethod', 'GetMethods', 'GetProperty', 'GetProperties', 'GetMember', 'GetMembers',
  'GetConstructor', 'GetConstructors', 'JsonSerializer', 'JsonSerializerOptions', 'JsonTypeInfo',
  // Security review S22: the reflection serializer's extension methods name no JsonSerializer.
  'Deserialize', 'DeserializeAsync', 'Serialize', 'SerializeAsync', 'SerializeToElement', 'SerializeToDocument',
  'SerializeToNode', 'SerializeToUtf8Bytes'])
const SQL_TEXT = new Set(['SqlText', 'AppendLiteral', 'AppendFormatted'])
// Security review S4: exemptions name files, not the Commons directory.
const SQL_TEXT_FILES = new Set(['src/Library.Commons/SqlText.cs', 'src/Library.Commons/OwnerSql.cs'])
const DRIVER_FILE = 'src/Library.Commons/SqliteDatabase.cs'
// Security review S3: a module's factory is exactly src/Library.<Module>/<Module>Database.cs.
const FACTORY = /^src\/Library\.([A-Za-z]+)\/\1Database\.cs$/

/**
 * Where a C# word may stand, by file (relative to apps/dotnet). These rules keep the SQL capability the only
 * way from a module's code to its tables: the driver only in Commons' SqliteDatabase.cs, SqlText only in its
 * own files, and Exec, Prepare and Open only in a module's factory, Exec and Prepare each with one literal.
 * The C# extractor (dotnet-extract.ts, P9-6) holds G4's factory half: it runs each factory Exec and Prepare
 * literal through g4-data.ts's checkStatement and refuses any factory literal that is not a plain "...".
 * G2 (layers) has no C# counterpart yet.
 */
export function checkCSharpPlacement(file: string, text: string): LineFinding[] {
  const production = file.startsWith('src/')
  const factory = FACTORY.test(file) && !file.startsWith('src/Library.Commons/')
  const findings: Finding[] = []
  const formats: number[] = []
  const view = codeView(text, formats)
  // Security review S15: a format clause is culture-dependent and was where the lexer and Roslyn parted.
  if (production) {
    for (const offset of formats) {
      findings.push({ offset, rule: 'CS-unreadable-code', message: 'format specifier in an interpolation hole: write value.ToString(format, CultureInfo.InvariantCulture) (P9-2 security review S15)' })
    }
  }
  // Security review S25 and S26, as the Node scanner does (imports.ts): Roslyn also ends a line at a lone
  // CR and at U+0085, U+2028 and U+2029, and takes \v, \f and U+001A as white space, where the gate's
  // views do not. None of them belongs in source.
  const oddSpace = /\r(?!\n)|[\u0085\u2028\u2029\v\f\u001a]/.exec(text)
  if (oddSpace !== null) {
    findings.push({ offset: oddSpace.index, rule: 'CS-unreadable-code', message: `character U+${oddSpace[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}: a line break or white space the compiler reads differently from the gate (P9-2 security review S25, S26)` })
  }
  // Security review S16: a directive's text (#region @") or an inactive #if section is not code to Roslyn.
  for (const line of view.matchAll(/^[ \t\ufeff]*#/gm)) {
    findings.push({ offset: line.index + line[0].length - 1, rule: 'CS-unreadable-code', message: 'preprocessor directive: not allowed in apps/dotnet, its text and inactive sections hide code from the gates (P9-2 security review S16)' })
  }
  // Security review S17: a backslash left in code is an escape in a name, inside a hole too.
  const backslash = view.indexOf('\\')
  if (backslash !== -1) {
    findings.push({ offset: backslash, rule: 'CS-unreadable-code', message: 'backslash in code: a Unicode escape in a name hides it, also inside an interpolation hole (P9-2 security review S17)' })
  }
  // Security review S2: Roslyn drops Unicode formatting characters inside a name, which would split it
  // into harmless words here. Outside comments and literal text, code is ASCII (a leading BOM aside).
  for (let index = 0; index < view.length; index += 1) {
    const unit = view.charCodeAt(index)
    if (unit > 0x7e && !(index === 0 && unit === 0xfeff)) {
      findings.push({ offset: index, rule: 'CS-unreadable-code', message: `character U+${unit.toString(16).toUpperCase().padStart(4, '0')}: code outside comments and literal text is ASCII (P9-2 security review S2)` })
      break
    }
  }
  // D38: only a module's TestAccess.cs grants internals, and only to Library.Tests; never Library.Commons.
  const testAccess = /^src\/Library\.(?!Commons\/)[A-Za-z]+\/TestAccess\.cs$/.test(file)
  for (const match of view.matchAll(/\bInternalsVisibleTo(?:Attribute)?\b/g)) {
    // The view keeps offsets, so the raw text at the same place must be exactly the one grant.
    const granted = text.startsWith('InternalsVisibleTo("Library.Tests")]', match.index) && text.slice(0, match.index).trimEnd().endsWith('[assembly:')
    if (!testAccess || !granted) {
      findings.push({ offset: match.index, rule: 'CS-internals', message: 'InternalsVisibleTo: only src/Library.<Module>/TestAccess.cs may grant internals, and only as [assembly: InternalsVisibleTo("Library.Tests")], never in Library.Commons (D38)' })
    }
  }
  // Security review S18: @Exec is the name Exec.
  const tokens = csTokens(view.replace(/@(?=[A-Za-z_])/g, ' '))
  tokens.forEach((token, index) => {
    if (!token.word) return
    const value = token.value
    const previous = tokens[index - 1]?.value
    const member = previous === '.' || previous === '?.'
    if (DEFERRED_WORK.has(value) && !(file === DEFERRED_WORK_CHECK && (value === 'Task' || value === 'ValueTask'))) {
      findings.push({ offset: token.offset, rule: 'CS-synchronous', message: `${value}: the app is synchronous, as the Node port is, and work deferred past a transaction would run after its COMMIT (P9-2 reviews D6, S5)` })
    } else if (REFLECTION.has(value)) {
      findings.push({ offset: token.offset, rule: 'CS-reflection', message: `${value}: reflection, and the reflection serializer, are refused (P9-2 reviews D5, S6)` })
    } else if (production && SQL_TEXT.has(value) && !SQL_TEXT_FILES.has(file)) {
      findings.push({ offset: token.offset, rule: 'CS-sql-placement', message: `${value}: SqlText belongs to SqlText.cs and OwnerSql.cs; write SQL as capability.Sql($"...") (P9-2 reviews D3, S4)` })
    } else if (production && file !== DRIVER_FILE && (value.startsWith('SQLitePCL') || (value.startsWith('Sqlite') && value !== 'SqliteDatabase'))) {
      findings.push({ offset: token.offset, rule: 'CS-sql-placement', message: `${value}: the SQLite driver belongs to Library.Commons/SqliteDatabase.cs; a module reaches its database through SqliteDatabase in its factory (P9-2 reviews D5, S4)` })
    } else if (production && file !== DRIVER_FILE && (value === 'SqliteDatabase' || (member && (value === 'Exec' || value === 'Prepare' || value === 'Open')))) {
      if (!factory) {
        findings.push({ offset: token.offset, rule: 'CS-sql-placement', message: `${value}: only a module's database factory (src/Library.<Module>/<Module>Database.cs) opens its database, runs its schema and prepares statements, as G4 limits db.exec and db.prepare to database.ts (P9-2 reviews D5, S3)` })
      } else if (member && value !== 'Open' && (tokens[index + 1]?.value !== '(' || tokens[index + 2]?.value !== '0' || tokens[index + 3]?.value !== ')')) {
        findings.push({ offset: token.offset, rule: 'CS-sql-placement', message: `${value}: the factory passes one plain string literal, which G4's C# half can read (P9-2 security review S3)` })
      }
    }
  })
  return byLine(text, findings)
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

// ---------------------------------------------------------------- lock files (6.1.2, 6.2.2)

type LockEntry = { type?: unknown; resolved?: unknown; contentHash?: unknown }

/** Every package of a packages.lock.json must be a reviewed one with its reviewed contentHash. */
export function checkLockFile(text: string): string[] {
  let parsed: { version?: unknown; dependencies?: Record<string, Record<string, LockEntry>> }
  try {
    parsed = JSON.parse(text)
  } catch {
    return ['not valid JSON']
  }
  const frameworks = Object.keys(parsed.dependencies ?? {})
  if (parsed.version !== 1 || frameworks.length !== 1 || frameworks[0] !== 'net10.0') {
    return ['a lock file is version 1 with only net10.0']
  }
  const problems: string[] = []
  for (const [id, entry] of Object.entries(parsed.dependencies?.['net10.0'] ?? {})) {
    if (entry.type === 'Project') continue
    const key = `${id}@${String(entry.resolved)}`
    if (!REVIEWED_CONTENT.has(key)) problems.push(`${key} is not a reviewed package at its reviewed version`)
    else if (entry.contentHash !== REVIEWED_CONTENT.get(key)) problems.push(`${key} has a contentHash other than the reviewed package's`)
  }
  return problems
}

// ---------------------------------------------------------------- above apps/dotnet (review F1)

// MSBuild, NuGet, Roslyn and the dotnet host search upward from the project or the working directory for these
// (lowercase names). Above apps/dotnet they could only come from the repository root or apps/, so both are checked.
const ANCESTOR_BUILD_FILES = new Set(['directory.build.props', 'directory.build.targets', 'directory.build.rsp',
  'directory.packages.props', 'directory.solution.props', 'directory.solution.targets', 'global.json', 'nuget.config',
  '.editorconfig', '.globalconfig'])

/** Build files in `repo` and `repo/apps` that a .NET build below apps/dotnet would read. */
export function checkAncestors(repo: string): BuildFileViolation[] {
  const violations: BuildFileViolation[] = []
  for (const directory of ['', 'apps']) {
    for (const name of readdirSync(path.join(repo, directory))) {
      const low = name.toLowerCase()
      if (ANCESTOR_BUILD_FILES.has(low) || low.endsWith('.globalconfig') || low.endsWith('.rsp')) {
        violations.push({
          rule: 'NET-ancestor',
          file: directory === '' ? name : `${directory}/${name}`,
          line: 1,
          message: 'a .NET build file above apps/dotnet: the build would read it, so only apps/dotnet may hold build files (review F1)',
        })
      }
    }
  }
  return violations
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
        rule: 'NET-tree',
        file: rel,
        line: 1,
        message: entry.name.startsWith('.')
          ? 'the only dotfiles in apps/dotnet are the pinned .editorconfig and .gitignore (D31)'
          : 'name not allowed: only A-Z a-z 0-9 _ . - (the VM refuses others, review R35)',
      })
    } else if (stats.isSymbolicLink() || !(stats.isFile() || stats.isDirectory())) {
      violations.push({ rule: 'NET-tree', file: rel, line: 1, message: 'not a regular file or directory' })
    } else if (stats.isDirectory()) {
      if (FORBIDDEN_DIRECTORIES.has(entry.name.toLowerCase())) {
        violations.push({ rule: 'NET-tree', file: rel, line: 1, message: 'this directory is not allowed in apps/dotnet (build output or tool settings)' })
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
    if (!present.has(pinned)) violations.push({ rule: 'NET-pin', file: pinned, line: 1, message: 'a pinned build file is missing' })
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
          rule: 'NET-pin',
          file,
          line: 1,
          message: 'a protected build file (ADR 0005) differs from its pinned SHA-256: only the lead changes it, with tools/verify/dotnet-build-files.ts and the VM pins',
        })
      }
      if (file.endsWith('.csproj')) {
        for (const finding of checkProject(readFileSync(full, 'utf8'), referenceOk(file))) violations.push({ rule: 'NET-project', file, ...finding })
      }
      if (file.endsWith('packages.lock.json')) {
        for (const message of checkLockFile(readFileSync(full, 'utf8'))) violations.push({ rule: 'NET-lock', file, line: 1, message })
      }
    } else if (!/\.(cs|md)$/.test(file)) {
      violations.push({ rule: 'NET-tree', file, line: 1, message: 'only the pinned build files, C# sources (.cs) and Markdown (.md) may be in apps/dotnet; a new project or build file is the lead\'s, with its pin' })
    }
    if (file.endsWith('.cs')) {
      const source = readFileSync(full, 'utf8')
      for (const finding of checkCSharp(source)) violations.push({ file, ...finding })
      // A pinned file (the MTP entry point) is the lead's, reviewed with its pin.
      if (!isPinned(pins, file)) {
        for (const finding of checkCSharpPlacement(file, source)) violations.push({ file, ...finding })
      }
    }
  }
  return violations.sort((left, right) => (left.file === right.file ? left.line - right.line : left.file < right.file ? -1 : 1))
}

if (import.meta.main) {
  const repo = path.resolve(import.meta.dirname, '../..')
  const tree = path.join(repo, 'apps/dotnet')
  const violations = checkAncestors(repo)
  if (existsSync(tree)) {
    violations.push(...checkDotnetTree(tree, PINNED_BUILD_FILES).map((violation) => ({ ...violation, file: `apps/dotnet/${violation.file}` })))
  } else {
    console.log('dotnet build files: apps/dotnet does not exist; only the directories above it are checked')
  }
  for (const violation of violations) console.log(`${violation.file}:${violation.line}: ${violation.message}`)
  console.log(`dotnet build files: ${violations.length} violation(s)`)
  process.exitCode = violations.length > 0 ? 1 : 0
}
