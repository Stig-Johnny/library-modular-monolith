import { byLine, codeView, csTokens, DEFERRED_WORK, REFLECTION, type Finding, type LineFinding } from './dotnet-code.ts'

/** File and symbol matches are supplied by either the original reader or a validated repository policy. */
export type Placement = {
  source: string
  root: string
  factory(file: string): boolean
  internals(file: string): boolean
  testAssembly: string
  deferred(file: string, word: string): boolean
  sqlText: ReadonlySet<string>
  sqlFiles: ReadonlySet<string>
  driverFile: string
  driverType: string
  methods: ReadonlySet<string>
  open: string
  advice: { sql: string; driver: string; factory: string; internals: string }
}

/** Apply source-placement rules to one file, keeping code inside interpolation holes. */
export function inspectPlacement(policy: Placement, file: string, text: string): LineFinding[] {
  const production = file.startsWith(policy.source + '/')
  const factory = policy.factory(file)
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
    findings.push({ offset: line.index + line[0].length - 1, rule: 'CS-unreadable-code', message: `preprocessor directive: not allowed in ${policy.root}, its text and inactive sections hide code from the gates (P9-2 security review S16)` })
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
  // D38 restricts the assembly attribute to one file shape and one target.
  const testAccess = policy.internals(file)
  for (const match of view.matchAll(/\bInternalsVisibleTo(?:Attribute)?\b/g)) {
    // The view keeps offsets, so the raw text at the same place must be exactly the one grant.
    const granted = text.startsWith(`InternalsVisibleTo("${policy.testAssembly}")]`, match.index) && text.slice(0, match.index).trimEnd().endsWith('[assembly:')
    if (!testAccess || !granted) {
      findings.push({ offset: match.index, rule: 'CS-internals', message: policy.advice.internals })
    }
  }
  // Security review S18: @Exec is the name Exec.
  const tokens = csTokens(view.replace(/@(?=[A-Za-z_])/g, ' '))
  tokens.forEach((token, index) => {
    if (!token.word) return
    const value = token.value
    const previous = tokens[index - 1]?.value
    const member = previous === '.' || previous === '?.'
    if (DEFERRED_WORK.has(value) && !policy.deferred(file, value)) {
      findings.push({ offset: token.offset, rule: 'CS-synchronous', message: `${value}: the app is synchronous, as the Node port is, and work deferred past a transaction would run after its COMMIT (P9-2 reviews D6, S5)` })
    } else if (REFLECTION.has(value)) {
      findings.push({ offset: token.offset, rule: 'CS-reflection', message: `${value}: reflection, and the reflection serializer, are refused (P9-2 reviews D5, S6)` })
    } else if (production && policy.sqlText.has(value) && !policy.sqlFiles.has(file)) {
      findings.push({ offset: token.offset, rule: 'CS-sql-placement', message: `${value}: ${policy.advice.sql}` })
    } else if (production && file !== policy.driverFile && (value.startsWith('SQLitePCL') || (value.startsWith('Sqlite') && value !== policy.driverType))) {
      findings.push({ offset: token.offset, rule: 'CS-sql-placement', message: `${value}: ${policy.advice.driver}` })
    } else if (production && file !== policy.driverFile && (value === policy.driverType || (member && policy.methods.has(value)))) {
      if (!factory) {
        findings.push({ offset: token.offset, rule: 'CS-sql-placement', message: `${value}: ${policy.advice.factory}` })
      } else if (member && value !== policy.open && (tokens[index + 1]?.value !== '(' || tokens[index + 2]?.value !== '0' || tokens[index + 3]?.value !== ')')) {
        findings.push({ offset: token.offset, rule: 'CS-sql-placement', message: `${value}: the factory passes one plain string literal, which G4's C# half can read (P9-2 security review S3)` })
      }
    }
  })
  return byLine(text, findings)
}

