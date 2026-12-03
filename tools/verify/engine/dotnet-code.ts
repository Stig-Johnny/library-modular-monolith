/** A finding in one file's text, at its offset; the checks return it at its line. */
export type Finding = { offset: number; rule: string; message: string }
export type LineFinding = { line: number; rule: string; message: string }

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
export function byLine(text: string, findings: Finding[]): LineFinding[] {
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

export const DEFERRED_WORK = new Set(['async', 'await', 'yield', 'Task', 'ValueTask', 'Lazy', 'Thread', 'ThreadPool',
  'Timer', 'ContinueWith', 'Parallel', 'SynchronizationContext', 'TaskFactory', 'CancellationToken',
  // Security review S28: callbacks that run after Main's last transaction, on its thread or another.
  'AppDomain', 'AppContext', 'ProcessExit', 'UnhandledException', 'CancelKeyPress', 'PosixSignalRegistration'])
// The C# test rule (dotnet-tests.ts, D50) refuses these too, with the other reflection names it adds.
export const REFLECTION: ReadonlySet<string> = new Set(['UnsafeAccessor', 'UnsafeAccessorAttribute', 'Activator', 'BindingFlags', 'InvokeMember',
  'GetField', 'GetFields', 'GetMethod', 'GetMethods', 'GetProperty', 'GetProperties', 'GetMember', 'GetMembers',
  'GetConstructor', 'GetConstructors', 'JsonSerializer', 'JsonSerializerOptions', 'JsonTypeInfo',
  // Security review S22: the reflection serializer's extension methods name no JsonSerializer.
  'Deserialize', 'DeserializeAsync', 'Serialize', 'SerializeAsync', 'SerializeToElement', 'SerializeToDocument',
  'SerializeToNode', 'SerializeToUtf8Bytes'])

// C# specification section 6.2.5. In an expression the token following a complete type argument list
// distinguishes a generic name from comparisons. Tokens inside a generic name cannot be call arguments.
const AFTER_TYPE_ARGUMENTS = new Set(['(', ')', ']', '}', ':', ';', ',', '.', '?.', '?', '==', '!=', '|', '^',
  '&&', '||', '&', '[', '=>', '<', '<=', '>=', 'is', 'as'])
const TYPE_CONTEXTS = new Set(['is', 'case', 'as', 'new', 'out', 'not', 'and', 'or'])
const TYPE_PARENS = new Set(['catch', 'typeof', 'sizeof', 'nameof', 'default', 'return', 'is', 'case', 'as', 'not', 'and', 'or'])
const PATTERN_PREFIX = new Set(['is', 'case', 'not', 'and', 'or'])

/** Read a complete generic argument list, including qualified types, nested generics, tuples and array ranks. */
function afterTypeArguments(tokens: readonly CsToken[], open: number): number {
  let at = open
  const take = (value: string): boolean => {
    if (tokens[at]?.value !== value) return false
    at++
    return true
  }
  const name = (): boolean => {
    if (!/^[A-Za-z_]/.test(tokens[at]?.value ?? '')) return false
    at++
    return true
  }
  function typeList(): boolean {
    if (!take('<')) return false
    do { if (!type()) return false } while (take(','))
    return take('>')
  }
  function tupleElement(): boolean {
    if (!type()) return false
    name() // A tuple element may have a name.
    return true
  }
  function type(): boolean {
    if (take('(')) {
      if (!tupleElement() || !take(',')) return false
      do { if (!tupleElement()) return false } while (take(','))
      if (!take(')')) return false
    } else {
      do {
        if (!name()) return false
        if (tokens[at]?.value === '<' && !typeList()) return false
      } while (take('.') || take('::'))
    }
    while (take('?') || take('*') || take('[')) {
      if (tokens[at - 1]?.value !== '[') continue
      while (take(',')) { /* rank */ }
      if (!take(']')) return false
    }
    return true
  }
  return typeList() ? at : -1
}

/** Positions of bare identifiers passed as positional values. Each token belongs to its innermost group. */
export function standaloneValueArguments(tokens: readonly CsToken[]): Set<number> {
  const values = new Set<number>()
  const callGroups: boolean[] = []
  for (let at = 0; at < tokens.length; at++) {
    const token = tokens[at]
    const before = tokens[at - 1]?.value ?? ''
    if (token?.value === '<' && tokens[at - 1]?.word) {
      const after = afterTypeArguments(tokens, at)
      let first = at - 1
      while (first >= 2 && ['.', '::'].includes(tokens[first - 1]?.value ?? '')) first -= 2
      if (after > 0 && (AFTER_TYPE_ARGUMENTS.has(tokens[after]?.value ?? '') || TYPE_CONTEXTS.has(tokens[first - 1]?.value ?? ''))) {
        at = after - 1
        continue
      }
    }
    if (token?.value === '(' || token?.value === '[' || token?.value === '{') {
      callGroups.push(token.value === '(' && (before === '>' || !!tokens[at - 1]?.word) &&
        !TYPE_PARENS.has(before) && !PATTERN_PREFIX.has(tokens[at - 2]?.value ?? ''))
    } else if (token?.value === ')' || token?.value === ']' || token?.value === '}') {
      callGroups.pop()
    } else if (token?.word && callGroups.at(-1) && (before === '(' || before === ',') &&
        [')', ','].includes(tokens[at + 1]?.value ?? '')) {
      values.add(at)
    }
  }
  return values
}
