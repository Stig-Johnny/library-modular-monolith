// The one register of the rules the gates enforce (D52, plan row V-1). Each rule is `design` (good design
// or trustworthy evidence for any team, human or model) or `worker` (a guard rail added because the
// DeepSeek worker, D19, kept making one mistake that a reviewer of a stronger author would catch by
// reading). A rule that keeps the evidence or the sandbox honest is `design`, never `worker`. Every
// violation a gate reports carries its rule's id; `node tools/verify/all.ts --without worker` drops the
// violations of the worker rules and nothing else. G5 (flows.ts) and G7 (tsc) run as whole steps outside
// all.ts and are design; they report no per-rule id, so they are not in this table.
//
// One rule per line: id | gate | kind | summary | motivated by. It is text, not an array of objects,
// because a long run of objects of one shape is a clone to G6.

export type RuleKind = 'design' | 'worker'

export type Rule = { id: string; gate: string; kind: RuleKind; summary: string; motivatedBy: string }

const TABLE = `
G1-scan | G1 | design | The import scanner fails closed: a file it cannot read, a package, require, a non-literal import(), a specifier not spelled plainly, a path that leaves src/ or does not resolve | README "What the scanner reads"; ADR 0002 (no packages); G1 reviews
G1-source-layout | G1 | design | Every file under src/ has a place in the source layout | README "Source layout (what G1 and G2 read)"
G1-loading | G1 | design | No dynamic loading names (process, globalThis, eval, Function, createRequire, ...) and no regex literals; main.ts may read process.env and process.argv only | README "No loading behind the scanner's back"; three independent reviews
G1-manifest-import | G1 | design | module.ts imports nothing, is never re-exported, and only its module face or main.ts imports it | G3 reads each manifest as one literal (README "Code shapes G3 and G4 read")
G1-database-import | G1 | design | database.ts is never re-exported, never imported by another module, and imported only by its module face (or as a type by its infrastructure) | SQL goes through the module's capability (G4, J06); G1 second review
G1-module-edge | G1 | design | An import between modules is an edge of the modules diagram | modules.md contract (D13)
G1-past-face | G1 | design | An import between modules or lending components targets the other side's index.ts | modules.md and lending-components contracts
G1-component-edge | G1 | design | An import between lending components, or from one to another module, is an edge of lending-components | lending-components contract
G1-cycle | G1 | design | No cycle of value imports between files | README G1
G2-scan | G2 | design | The import scanner's refusal (G1-scan), reported by G2 | README "What the scanner reads"
G2-builtin | G2 | design | Each file uses only the built-ins its place allows: per layer as layers.md says, node:sqlite in database.ts (as import type in infrastructure, never re-exported), node:fs in main.ts only, none elsewhere | layers.md contract; D46
G2-own-face | G2 | design | A layer does not import its own component's index.ts | README G2 (going through the face would hide a layer violation)
G2-layer-edge | G2 | design | An import between two layers of one component is an edge of layers | layers.md contract
G3-module-missing | G3 | design | A module with an index.ts has its module.ts | events.md contract
G3-manifest-shape | G3 | design | module.ts is the one manifest literal G3 reads: the accepted shape, no component or event listed twice | README "Code shapes G3 and G4 read"; G3 review addition
G3-manifest-component | G3 | design | A manifest names only its own module's components | G3 review R3
G3-event-edge | G3 | design | The manifests' publishes and handles equal the events diagram, in both directions | events.md contract (D13)
G4-scan | G4 | design | The import scanner's refusal (G1-scan), reported by G4 | README "What the scanner reads"
G4-sql-tag | G4 | design | SQL is written only with the db.sql tag: no other tag, alias, brackets or type arguments | G4 re-review addition
G4-factory-call | G4 | design | .exec and .prepare only in a module's database factory, each with a string literal; an sql template only inside an owner | J06 rulings (the SQL capability)
G4-sql-unreadable | G4 | design | SQL the gate cannot analyse fails: ATTACH, PRAGMA, comments, more than one statement, quoted or dynamic identifiers, backslashes, load_extension | README G4 (G4 fails closed on SQL it cannot read)
G4-table-owner | G4 | design | SQL names only its owner's tables from data.md; a CTE does not shadow a table | data.md contract
G6-scan | G6 | design | A file G6 cannot tokenize fails | README G6
G6-clone | G6 | design | No clone of 60 or more normalised tokens in src/ or tools/verify unless one exception waives it | D19 ("one concept, one home" in code-standards.md)
G6-exception | G6 | design | A clone exception has not expired and still matches its one clone | review S-15 (an exception waives one clone, by its fingerprint)
G7-reviewed-install | G7 | design | Before npm ci, package.json and package-lock.json install exactly the reviewed typescript 6.0.3 tarball from the npm registry, with no other package and no .npmrc, npm-shrinkwrap.json, yarn.lock or pnpm-lock.yaml | TypeScript review conditions 6.1 and 6.15 (D53); V-6 design
G8-scan | G8 | design | A src/ or test file G8 cannot tokenize fails | README G8
G8-cast-reason | G8 | worker | A cast (as) in src/ has a one-line reason in a comment on the line above | D19; job J06-C1 finding Q4, an unchecked bookType as BookType (docs/reviews/J06.md; docs/worker.md first-pass table)
G8-unused-export | G8 | worker | An export in src/ is imported by another src/ file (a face's from outside its directory; tests do not count) | D19; job J06-C1 finding Q6, a book face exporting the repository and the whole domain (docs/reviews/J06.md; docs/worker.md); review S-17 made it follow imports
G8-assert-in-if | G8 | worker | No assertion other than assert.fail inside an if in a test | D19; job J06-C1, weak tests (docs/worker.md first-pass table; finding Q8 in docs/reviews/J06.md); seen again as J06-C2 finding R6
G8-flow-log-writer | G8 | design | No test imports main.ts's flow log writer, by name or with * | G5 evidence: the recorder, not the test, writes the flow log (D46)
G8-test-reads-only | G8 | design | A test reaches no file writer: node:fs only by name and only its readers, no other built-in or package, plain relative imports from src/, test/ and two verify tools, node:test's test only called, no declare, dynamic import, process, globalThis, require, getBuiltinModule or JSON, every file under test/ a regular .ts file | G5 evidence (D46); G5 reviews R1, N1, N2, P2-A to P2-H
CS-layout | DOTNET | design | A C# file sits in a known project and folder (a layer folder, or a module's top file), declares one file-scoped namespace that matches its place, and its type declarations can be read | P9-6; P9-6 review R7; #94 review Y1
CS-unknown-name | DOTNET | design | Every Library namespace or type a C# file names resolves | P9-6 (fails closed on what it cannot place)
CS-module-edge | DOTNET | design | A C# reference between modules is an edge of the modules diagram | modules.md contract (D39)
CS-component-edge | DOTNET | design | A C# reference between lending components is an edge of lending-components | lending-components contract (D39, D40)
CS-event-edge | DOTNET | design | A C# manifest's events are edges of the events diagram | events.md contract (D39)
CS-data-edge | DOTNET | design | A table a C# factory creates or lists is an edge of the data diagram | data.md contract (D39)
CS-layer-edge | DOTNET | design | G2 for C#: a layer's reference to another layer is an edge of layers; no reference to its own face or, as a value, to its module's factory; a type declared in one layer only | #94 (G2 for C#), review Y1
CS-builtin | DOTNET | design | G2's built-in rule for C#: a layer, face, the lending root and Library/ name no System or Microsoft name outside the allowed namespaces, no file, network, process, console, environment or random type, no new Guid | #94 reviews Y3 and Y5; D50 (Main.cs may name File, Directory and Path)
CS-file-types | DOTNET | design | Commons and the factories name no file or network type: only Library/Main.cs writes the flow log | D50; J07-4 lead review F1
CS-refused-form | DOTNET | design | No global using, P/Invoke, extension method, target-typed new or with-expression on a manifest: each reaches code without a name the extractor sees | P9-6 reviews R1, R3, R4; #94 review Y4
CS-factory-sql | DOTNET | design | A factory's string literals are plain, each Exec and Prepare takes one literal that passes G4's statement check, owner lists are literal and name created tables, CREATE TABLE names are readable | P9-6 reviews R2 and R5 (G4's factory half for C#)
CS-manifest-literal | DOTNET | design | One literal new Manifest(...) in each manifest file and none elsewhere | P9-6 review R4; confirm C3
CS-table-list | DOTNET | design | Commons' Tables.All is a literal list equal to the data diagram's tables | S-10
CS-test-reads-only | DOTNET-TESTS | design | A C# test only reads files (File.ReadAllText, File.Exists, Path.Combine, Path.GetTempPath; the support also its log directory): no other file type, process, environment, reflection, P/Invoke, or System or Microsoft name outside the allowed namespaces | D50 (G8-test-reads-only's twin); J07-4
PARITY-unreadable | PARITY | design | Every Node test file and test form can be read by the parity gate | P9-6 review R6
PARITY-missing | PARITY | design | Every Node test has a C# test with the same DisplayName, outside the named exceptions | P9-6 (the port drops no scenario unseen)
PARITY-exception | PARITY | design | A parity exception still names a Node test and has no C# test | P9-6 (a stale exception fails)
NET-ancestor | BUILD-FILES | design | No .NET build file in the repository root or apps/, where a build below would read it | build-file review F1
NET-tree | BUILD-FILES | design | apps/dotnet holds only pinned build files, C# sources and Markdown, with plain names, no other dotfile, no link and no build output or tool directory | ADR 0005; D31; review R35
NET-pin | BUILD-FILES | design | Every pinned build file is present and matches its SHA-256 | ADR 0005
NET-project | BUILD-FILES | design | A project file uses only the C8 allow-list: plain MSBuild XML, no expansions, only reviewed packages and pinned project references | dotnet-sdk-review.md C8
NET-lock | BUILD-FILES | design | A lock file is version 1 for net10.0 and every package is a reviewed one at its reviewed content hash | nuget-mstest-sqlite-review.md 6.1.2 and 6.2.2
CS-sqlite-extension | BUILD-FILES | design | No SQLite extension loading | nuget-mstest-sqlite-review.md 6.2.5
CS-unsafe | BUILD-FILES | design | No MemoryMarshal, Unsafe, CollectionsMarshal, unsafe code, [InlineArray] or Unicode escape in a name, which the VM's strict assembly scan refuses | D30 (the VM scan stays the hard control; CI has no assembly scan)
CS-collection-expressions | BUILD-FILES | design | No collection expression, which the compiler may lower with the helpers the VM refuses | D30
CS-params-span | BUILD-FILES | design | No params span parameter and no common call that binds to a params ReadOnlySpan overload | D30
CS-unreadable-code | BUILD-FILES | design | C# code the gates could misread fails: a format specifier in an interpolation hole, a line break or space the compiler reads differently, a preprocessor directive, a backslash in code, non-ASCII code | P9-2 security reviews S2, S15, S16, S17, S25, S26; D37
CS-internals | BUILD-FILES | design | Only a module's TestAccess.cs grants internals, and only to Library.Tests | D38
CS-synchronous | BUILD-FILES | design | No async, await, yield, task, thread, timer or exit callback: work deferred past a transaction would run after its COMMIT | P9-2 reviews D6, S5; security review S28
CS-reflection | BUILD-FILES | design | No reflection and no reflection serializer | P9-2 reviews D5, S6; security review S22
CS-sql-placement | BUILD-FILES | design | The SQLite driver only in SqliteDatabase.cs, SqlText only in its files, Exec, Prepare and Open only in a module's factory, each with one plain literal | P9-2 reviews D3, D5, S3, S4 (the SQL capability for C#)
`

function isKind(value: string | undefined): value is RuleKind {
  return value === 'design' || value === 'worker'
}

/** One table line as a rule; anything but five fields with a known kind throws. */
function parseRule(line: string): Rule {
  const fields = line.split(' | ').map((field) => field.trim())
  const [id, gate, kind, summary, motivatedBy] = fields
  if (fields.length !== 5 || id === undefined || gate === undefined || summary === undefined || motivatedBy === undefined) {
    throw new Error(`rules.ts: not a rule line: ${line}`)
  }
  if (!isKind(kind)) throw new Error(`rules.ts: unknown kind in: ${line}`)
  return { id, gate, kind, summary, motivatedBy }
}

export const RULES: readonly Rule[] = TABLE.split('\n').filter((line) => line.trim() !== '').map(parseRule)

const KINDS: ReadonlyMap<string, RuleKind> = new Map(RULES.map((rule): [string, RuleKind] => [rule.id, rule.kind]))

/** The kind of a rule; an id the register lacks throws (a gate that emits one is a bug in the gate). */
export function kindOf(id: string): RuleKind {
  const kind = KINDS.get(id)
  if (kind === undefined) throw new Error(`internal: rule ${id} is not in tools/verify/rules.ts`)
  return kind
}
