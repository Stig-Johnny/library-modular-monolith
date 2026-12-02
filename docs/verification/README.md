---
title: Verification
status: updated by hand 2026-11-30 (V-6, steps 1 to 5: the gates read through TypeScript's parser, the hand lexer retired; V-1: rule kinds and the --without worker switch; J07-4, the lead's half) — G1, G2, G3, G4 (static and runtime halves), G6, G8, G7's type check, the C# extractor with test-name parity, G5's comparer, Node's recorder and the compare step built; G5's C# recorder and the .NET compare step (J07-4); the rest of G7 designed
---

# Verification

The Node and C# gates use the repository configuration in `tools/verify/config/`. Their public
commands and import paths are stable. During V-7 Step 5 the test suite compares the shipped gates
with the original readers, including the output of `--without worker`. G5 compares both projections
on the same Node and .NET recordings. The .NET pre-build command uses the authenticated policy that
selected CI’s build target. The [migration baseline](v7-baseline.md) records the inputs and results.

`node tools/verify/all.ts` runs the gates; G7 is the type check and test run. All of it runs in
the worker VM (`repo-tool check all`: tests, gates, then types) and, once a workflow exists, in
CI. **Built so far:** the contract parser, G1 and G2 (each broken fixture fails with its expected
message; `node --test` checks that), the static parts of G3 and G4, G3's start-up half (the bus's
`seal()`, J05), G4's runtime half (the per-owner SQL capability, J06), and G7's type check
(`tsc --noEmit --strict` with TypeScript 6.0.3 in the worker VM; a deliberate type error fails it).
G6 (clones) and G8 (code standards) run on the real repository (D19). G5's comparer (J07-1) and
Node's recorder (J07-2), the compare step (J07-5) and the C# recorder (J07-4) are built, and G7's coverage
and mutation parts are designed below and not built. A gate counts as working only once its broken fixture fails for the right reason.

**Rule kinds (D52):** 60 design and 3 worker rules, exposed by `tools/verify/rules.ts` with classifications from `engine/rule-register.ts`; every
violation a gate reports carries its rule's id, and [code standards](../code-standards.md) shows each rule's kind.
A `worker` rule is a guard rail for the DeepSeek worker (D19); a rule that keeps the evidence or the sandbox
honest is always `design`. `node tools/verify/all.ts --without worker` leaves the worker rules' violations out
of the report and the exit code and prints one line with how many it dropped; CI and the VM run every rule.
`tools/verify/rules.test.ts` fails when these counts or that table differ from the register.

## Gates

| Gate | Contract | Fails when |
|---|---|---|
| **G1 Modules** | [modules.md](../architecture/modules.md) | An import is not an edge; an import reaches past an `index.ts`; a cycle. Imports and re-exports are read from TypeScript's syntax tree (since V-6 step 4) and resolved, not pattern-matched; an import or `require(` after a spread is read too (#144) |
| **G2 Layers** | [layers.md](../architecture/layers.md) | An import between layers is not an edge; a layer uses a built-in it is not allowed; outside the layers, any built-in except `node:sqlite` in a module's `database.ts` and `node:fs` in `main.ts` (D46: only main.ts writes the flow logs) |
| **G3 Events** | [events.md](../architecture/events.md) | A manifest or a registered handler differs from the diagram, in either direction; a publish the manifest does not allow for the publisher it names |
| **G4 Data** | [data.md](../architecture/data.md) | `node:sqlite`, `.exec(` or `.prepare(` outside a module's factory; SQL naming another owner's table; `ATTACH`; SQL the gate cannot analyse |
| **G5 Flows** | [flows/](../architecture/flows/) | A recorded flow differs from its diagram (rules below); a pilot flow has no log in an app; a log names no designed flow or records nothing; a final-state assertion fails. The comparer (J07-1), Node's recorder (J07-2) and the compare step (J07-5; the .NET job's with J07-4) and the C# recorder (J07-4) are built |
| **G6 Clones** | — | A clone of 60 or more normalised tokens (names and literals replaced; import and re-export statements left out) in `src/` or `tools/verify` (not tests or fixtures), unless `tools/verify/duplicates-baseline.json` waives that one clone by its fingerprint, with an owner, a rationale and an expiry. An expired exception fails, and so does one that matches no clone any more. Built (D19) |
| **G7 Types and tests** | — | `tsc --noEmit --strict` fails (built); a test fails; a domain file under 90 % line coverage, counting files no test loads as 0 %; a policy mutant survives |
| **.NET build files** | — | Before any `dotnet` command, in the VM and in CI: a file in `apps/dotnet` that is not a pinned build file (`tools/verify/config/dotnet-build.json` holds their SHA-256 values), a C# source or Markdown; a pinned file that differs or is missing; a lock-file package that is not one of the 15 reviewed ones at its reviewed content hash; a build file (`Directory.*`, `global.json`, `NuGet.Config`, `.editorconfig`, `.globalconfig`, `*.rsp`) in the repository root or `apps/`, where a build below would find it; a dotfile other than `.editorconfig` and `.gitignore` (D31); a name outside A-Z a-z 0-9 `_ . -`; a project file element outside the allow-list of dotnet-sdk-review.md C8; SQLite extension loading; and, by D30, `MemoryMarshal`, `Unsafe`, `CollectionsMarshal`, `unsafe`, `[InlineArray]`, `params` span parameters, collection expressions and the common calls that bind to a `params` span overload. Since P9-2 (#75) also the C# placement rules, which keep the SQL capability the only way from module code to its tables (since P9-6, #91, the C# extractor below holds G4's data and factory halves for C#, and since #94 G2's layer and built-in rules): outside its named Commons files, production code may not name the SQLite driver or build a `SqlText`; `Exec` and `Prepare` appear only in a module's `<Module>Database.cs`, each with one plain string literal; `async`, `await`, `yield`, tasks, threads, timers, exit callbacks, reflection and the reflection serializer, preprocessor directives, a backslash in code, non-ASCII code and line breaks or spaces the compiler reads differently are refused; code inside interpolation holes is read as code. A text scanner is a detector: a bypass that needs deliberately obfuscated C# is a follow-up (D37). The VM's own pins and its scan of the built assemblies stay the hard control. Built (#45, #75) |
| **G8 Code standards** | [code standards](../code-standards.md) | In `src/`: a cast (`as`) without a one-line reason on the line above; an export no other `src/` file imports (followed through re-exports; a face's export must be imported from outside its directory; a use by tests alone does not count; an exported error class counts once anything names it). In tests: an assertion other than `assert.fail` inside an `if`; an import of main.ts's flow log writer (`openFlowLog`), or of main.ts with `*` (G5, D46); a built-in or package other than `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:sqlite` and `node:test`; a `node:fs` value other than `existsSync` and `readFileSync` (`support/library.ts` also `mkdtempSync` and `rmSync`), or `node:fs` imported whole or as a default; a dynamic `import()`; `process`, `globalThis`, `require`, `getBuiltinModule` or `JSON`; a `node:fs` name given as a string; an import G8 cannot read; `node:test` other than its default `test`, or that `test` used other than as a call starting its line (its default export also carries `run()`); a `declare` (a test-side declaration could type `node:test`'s `run()`, which runs any file); a relative import not spelled plainly, or outside `src/` and `test/` other than `tools/verify/contracts.ts` and `flows.ts`; a file under `test/` that is not a regular `.ts` file (G5 reviews R1, N1, N2). The C# tests have the twin rule (D50, "The C# app" below). Built (D19) |

Each gate has a broken project under `tools/verify/fixtures/<gate>/`: an illegal import, a cycle, a
layer violation, an undeclared handler, a cross-owner query, an `ATTACH`, a flow out of order, a
copied function, a mutant policy. `node --test tools/verify` asserts each gate **rejects** its
fixture with the expected message and **accepts** `src/`. Fixtures are excluded from every
production scan and from type checking.

Why our own gates rather than dependency-cruiser and jscpd: our security rule for this project
(ADR 0002). In a team we would review and adopt those tools.

## Contract grammar v1

- A contract is a fenced `mermaid` block whose **second line** is `%% contract: <name>`. A file may
  hold several contracts; names are unique, except `flow`, which must be followed by
  `%% test: <flow-name>`, the file's base name.
- Examples in prose use `%% example` and are ignored.
- Flowcharts: `a --> b`, event nodes `Name{{Name}}`, database nodes `id[(label)]`, blank lines.
  Sequence diagrams: `actor X`, `participant x`, `a->>b: Message` (command or port query),
  `a-->>b: Message` (event delivery).
- Anything else, a missing contract, or a duplicate name fails the parser.

## Source layout (what G1 and G2 read)

A file's place in an app's `src/` decides its module, component and layer. The gates read nothing else.
Paths in this section are relative to the app's directory: today `apps/node/`; `apps/dotnet/` and `apps/java/`
follow the same modules, components and layers in their own language's conventions ([ADR 0007](../adr/0007-apps-per-language.md)).

| Path | Module | Component | Layer |
|---|---|---|---|
| `src/main.ts` | `main` | — | — |
| `src/commons/**` | `commons` | — | — |
| `src/catalogue/index.ts` | `catalogue` | `catalogue` | — (public face) |
| `src/catalogue/<layer>/**` | `catalogue` | `catalogue` | `<layer>` |
| `src/catalogue/database.ts` | `catalogue` | — | — (database factory) |
| `src/catalogue/module.ts` | `catalogue` | — | — (event manifest) |
| `src/lending/index.ts` | `lending` | `root` | — |
| `src/lending/database.ts` | `lending` | — | — (database factory) |
| `src/lending/module.ts` | `lending` | — | — (event manifest) |
| `src/lending/<component>/index.ts` | `lending` | `<component>` | — (public face) |
| `src/lending/<component>/<layer>/**` | `lending` | `<component>` | `<layer>` |

`<component>` is `patron`, `book`, `dailysheet` or `patronprofile`; `<layer>` is `domain`,
`application`, `infrastructure` or `web`. `src/commons/index.ts` is the face of `commons`. Any other
file under `src/` (including a non-`.ts` file, a symlink or a directory named `*.ts`) fails G1
("file outside the source layout").

**What the scanner reads.** Since V-6 step 4 (D52, D53) a parser reads the code: every gate parses each file
with TypeScript 6.0.3's own parser (`ts.createSourceFile`, `tools/verify/source.ts`, under the review addendum's
conditions 6.11-6.14) and reads the imports, the SQL templates and the database calls from its syntax tree. Any
parse diagnostic fails the file ("cannot analyse file", at the diagnostic's line), so a recovered parse is never
read. The token stream G3, G6, G8 and the parity gate read comes from the parser's own scanner, guided by the tree
(so regular expression or division is the parser's decision, not a guess), in the shape the hand lexer gave it.
Three text checks stay as defence in depth (D37): files under `src/` are printable ASCII with LF line ends, checked
before the parser runs (a lone CR, U+2028 or U+2029 ends a `//` comment for JavaScript; a non-ASCII letter or space
could split or disguise a name); a keyword tripwire, by which every `import` token must be one the tree accepted,
every `from '<spec>'` must belong to an accepted import or export and `require(` fails wherever it is written; and
the loading hazards below, read on the tokens. A backslash in code still fails ("backslash outside a string").
It accepts `import … from '<spec>'`, `import '<spec>'`, `import type … from '<spec>'`,
`export … from '<spec>'` (re-exports count as imports) and `import('<literal>')`, also after a spread
(`{ ...import('<spec>') }` is an edge, and `{ ...require(x) }` fails; the hand lexer read both as properties,
#144). It refuses `import x = …`, `import defer`, `import.<name>` other than `import.meta`, and a decorated import
or export declaration. A relative
`<spec>` uses only `A-Z a-z 0-9 . _ / -` and must name an existing `.ts` file exactly as it is
spelled on disk, through no symlink (Node resolves a specifier as a URL, the gate as a path; `%`,
`\`, `?`, `#`, tabs and newlines would let the two disagree). Type-only imports count for G1 and G2 but not for cycles. Everything else fails G1:
`require(`, `import(` with a non-literal argument, a bare package name (no dependencies,
ADR 0002), a path that leaves `src/`, a missing file. The old hand lexer was retired in V-6 step 5, after an
equivalence test had compared it with the parser's path on every file and fixture the gates read (each difference
listed with its reason: the parser was the same or stricter). One known difference outside that corpus: a type-only
`typeof import('./db.ts').prepare` (or `.exec`, `.sql`) outside a database factory no longer trips G4 (a type position, with no runtime
path to SQL; step 4 review P3-1).

**No loading behind the scanner's back.** G1 fails on the identifiers `process`, `globalThis`,
`global`, `eval`, `Function` (also after `...`), `getBuiltinModule`, `createRequire` and `dlopen`,
on `.constructor`, a `constructor:` key or a `'constructor'` string, and on regular-expression
literals (use `new RegExp(…)`); the loading names count as bracket strings too
(`x['createRequire']`). `main.ts`, the composition root, may read `process.env` and
`process.argv`, and nothing else on this list (not `process['…']`, not `process.binding`). Every check runs Node with
`--disallow-code-generation-from-strings` (the `test` and `verify` scripts and the worker VM; CI
when G7 adds it), so
`eval` and `new Function` from strings throw however they are reached; `tools/verify/runtime.test.ts`
fails if a check runs without it.

The gates are a **detector, not a sandbox**. Generated code runs only in the worker VM and in CI,
and every patch is reviewed. The parser fails closed where the file is not TypeScript, and the rules above close the
routes a model could take by accident and the deliberate ones that independent reviews found. Since V-6 step 4 the
old known limit (a regular expression the hand lexer read as division, `if (ok) /a"/…`, could hide the rest of
its line) is gone: the parser decides. TypeScript's parser and Node's runtime can still disagree at the edges (a
parser differential); ASCII-only source and G7's `tsc --strict` on the same files narrow that, and a determined
obfuscation is for review to catch, not the gate.

**G1.** An import between two modules must be an edge of `modules` and must target the other
module's `index.ts` (`commons/index.ts` for `commons`). Inside `lending`, an import between
components must be an edge of `lending-components` and must target the component's `index.ts`;
an import from any lending component, `root` included, to another module must also be an edge of
`lending-components`. A module's `database.ts` may be imported as a value only by that module's
face (`catalogue/index.ts`, `lending/index.ts`), which wires it, and as `import type` by that
module's `infrastructure`; G1 fails on `export … from './database.ts'` (handing out an imported
binding by a local `export { … }` is G4's to catch). A cycle of value imports between files fails, naming the files.

**G2.** Inside one component, an import from one layer to another must be an edge of `layers`;
the public face and the database factory are not layers. Built-ins per layer are the table in
[layers](../architecture/layers.md); `infrastructure` may import `node:sqlite` only as
`import type`, because only the database factory opens a database (G4). Outside the layers,
`database.ts` may import `node:sqlite` and every other file (`main.ts`, `commons`, the public
faces) no built-in at all. `database.ts` may not re-export from `node:sqlite`
(`export … from 'node:sqlite'`); handing out a value it imported is G4's to catch. A layer
may not import its own component's `index.ts`: the face is for other components, and going
through it would hide a layer violation.

## Intended vs actual (D13)

`node tools/verify/extract.ts` draws the modules, lending-components and events diagrams as the
code has them (from the gates' own import graph and the manifests), stamped with the commit
(`GIT_COMMIT`, a full 40-character id; anything else is said as an unnamed revision) and the
generator's version (`tools/verify/generated.ts`, V-3: every generated file carries both), and lists for each what is built, what is designed but not built yet, and what is
built but not designed (which the gates reject). Every `all.ts` run ends with one line per diagram,
for example `design vs code: modules 0/6 edges built`, so progress against the design is visible in
every check. Generated blocks carry `%% generated: actual` and are never read as contracts.

## The C# app (P9-6)

`tools/verify/dotnet-extract.ts` reads `apps/dotnet/src` as text (comments and literal text blanked,
nothing compiled or run) and compares it with the same contracts through the same comparer as the
Node extractor. When `apps/dotnet/src` exists, `all.ts` prints its findings as `DOTNET <file>:<line>`
lines and one `design vs code: dotnet <diagram>` line per diagram (modules, lending-components,
events, data).

| Diagram | Read from |
|---|---|
| modules | Namespace references: `using` directives, qualified names resolved as C# does, and an ancestor namespace's types named without a using. A project is a module (`Library` is `main`). Not project references: "built" means used, as in Node, and the compiler and the pinned project files already refuse an undeclared reference |
| lending-components | The same references, from a file in `Library.Lending/<Folder>/` (`Book`, `Patron`, `DailySheet`, `PatronProfile`; the folder's namespace is `Library.Lending.<Folder>`) or from `LendingModule.cs` (`root`). The factory and `TestAccess.cs` are no component, and no other file may sit at Lending's or Catalogue's top (Node's `lending/` and `catalogue/` hold only `index.ts`, `database.ts` and `module.ts`; `TestAccess.cs` is D38's). D40: the root's references to Commons and Catalogue are not counted, because C# has no re-exports (Node's root reaches the same types through its components' faces); any other root edge still fails |
| events | The literal `new Manifest(publishes, handles)` in `CatalogueModule.cs` and `LendingModule.cs`; anything that is not a literal fails closed, and so does any other manifest construction (a second one, `new Library.Commons.Manifest(`, a target-typed `new(` outside Commons, a `with` that sets `Publishes` or `Handles`) |
| data | Each factory `Library.<P>/<P>Database.cs`: `CREATE [TEMP\|VIRTUAL] TABLE` literals and the `CreateOwnerSql` owner lists; a table in no list is the module's (outbox, receipts, dead letters). Every factory string literal must be a plain `"..."` (a raw, verbatim or interpolated one fails), and each `Exec` and `Prepare` literal passes G4's factory statement check (`g4-data.ts` `checkStatement`, the module as owner): `ATTACH`, `ALTER`, a schema-qualified or another module's table fail. `?1`-style placeholders read as G4's `?` followed by a number |
| layers (G2 for C#, #94) | A layer file is in `Library.Catalogue/<Layer>/` or `Library.Lending/<Component>/<Layer>/` (`Domain`, `Application`, `Infrastructure`, `Web`); any other folder there fails. `CatalogueModule.cs` and a file directly in a Lending component folder are that component's face. A layer file's reference to a type another layer of its component declares (unqualified, qualified, `using static` or an alias) must be an edge of `layers`; an attribute `[X]` names `XAttribute` too. A layer may not name its component's face, nor its module's factory type except as a type from infrastructure (Node's G1: `database.ts` only from the face, or `import type` from infrastructure; `new T` and `T.Member` count as values). A layer file, a face, the lending root and `Library/` may not use a built-in (Commons and the factories stay with the placement rules): the `System.IO`, `System.Net`, `System.Diagnostics` (but `System.Diagnostics.CodeAnalysis`), `System.Reflection`, `System.Security.Cryptography`, `Microsoft.Data` or `SQLitePCL` names, the file, network, process, console, environment and random types ImplicitUsings makes visible, a new Guid (`NewGuid`, `CreateVersion*`, a `using static` or alias of `System.Guid`); it uses a port instead. P/Invoke (`DllImport`, `LibraryImport`, `NativeLibrary`, `extern`, `System.Runtime.InteropServices`) is refused in every file of `apps/dotnet/src` |
| data, S-10 | Commons' `Tables.All` must list exactly the data contract's tables, as a literal (Node's S-10 test, which a C# test cannot run because it reads the contract) |

An edge the contracts do not have fails the check, naming its file and line (D39), as G1-G4 do for
Node; a designed edge not built yet is only counted. So do a namespace that does not match its
folder (one file-scoped namespace per file; Catalogue and Commons keep one namespace across their
folders; a file without one may hold assembly attributes only), an unknown project or `Library`
name, a manifest or owner list that is not literal, and an owner list naming a table never created.
Two C# forms reach code without a name the extractor can see, so they are refused anywhere in
`apps/dotnet/src`: `global using` (write a using in each file) and extension members (a `this` first
parameter, or a C# 14 `extension(...)` block).

**D50: the flow log writer in `Library/Main.cs`.** The C# flow log writer is private in `Library/Main.cs`, the
one file whose built-in rule allows `File`, `Directory` and `Path`, unqualified or as `System.IO.<Type>` in
code (never in a `using` directive, `using static` or alias). Every other file type (`FileStream`,
`FileInfo`, the stream readers and writers) stays refused there, and every other file keeps its rule: the
twin of D46 (`node:fs` in `main.ts` only). As in Node, the rule names types, not members: what `Main.cs`
does with `File` is for review. Commons and the module factories have no built-in role (they hold the
SQLite driver and the thread check), but they may not name a file or network type either, by any segment
of a name (J07-4 lead review F1), so the writer cannot move into Commons unseen.

**C# tests only read files** (D50, G8 rule 5's twin, `tools/verify/dotnet-tests.ts`; `all.ts` prints each
finding as `DOTNET apps/dotnet/tests/<file>:<line>`). In every C# file under `apps/dotnet/tests` but a
pinned one (the MTP entry point `Program.cs`, the lead's with its pin): `File`, `Path` and `Directory` only
as `File.ReadAllText`, `File.Exists`, `Path.Combine` and `Path.GetTempPath`, and in
`Support/TestLibrary.cs` also `Directory.CreateTempSubdirectory(...).FullName` (the path only: its
`DirectoryInfo` reaches `FileInfo` and its writers) and `Directory.Delete`, for its private log
directories; no other file type, `Process`, `Environment`, reflection (the build-file gate's list,
`Assembly`, `GetType`, the `*Info` types, `System.Reflection`) or P/Invoke, by name; no `System` name
outside the namespaces G2's built-in rule allows (so no `System.IO` name, using, alias or `using static`,
and no `System.Xml`, whose `XDocument.Save` writes a file) and no `Microsoft` name but MSTest's and
`Microsoft.Data.Sqlite`. A detector, not a proof (D37): like Node's rule it reads names, not what a
value can reach, and review reads every test patch.

**Test-name parity** (`tools/verify/test-parity.ts`): every literal title of a `test(...)` in
`apps/node/test` (either quote; a port contract's one-line `` `${name}: <text>` `` is read as `<text>`, which is how C# names the same contract test (#97); any other computed title is skipped and counted on a `PARITY skipped` line)
needs a C# test with the same literal `DisplayName` in `apps/dotnet/tests`, or the check fails with a
`PARITY` line. C#-only tests are fine. The exceptions list, each with its reason, is
`the contract databases are closed when done` (C# closes them in `[TestCleanup]`) and S-10 (checked by
the extractor, above); an exception that
matches no Node title, or that has a C# test, fails too, so the list cannot go stale. A test form the
gate cannot read fails as well: `describe(`, `it(`, `suite(`, `test.skip/only/todo`, a subtest
(`t.test('...')`), `test` used as a value, and any node:test import other than exactly
`import test from 'node:test'` (`pattern.test(x)`, a method with a computed argument, is ignored).

## Code shapes G3 and G4 read

**Event manifest (G3).** Each module has a `module.ts` that holds one literal and nothing else
(no imports, no other statements):

```ts
export const manifest = {
  publishes: { patron: ['BookPlacedOnHold', 'BookHoldCanceled'], book: ['BookDuplicateHoldFound'] },
  handles: { book: ['BookPlacedOnHold', 'BookHoldCanceled'], patron: ['BookDuplicateHoldFound'] },
} as const
```

Keys of `publishes` and `handles` are components of that module (`catalogue` for catalogue); values
are arrays of event names as string literals. G3 reads it with the scanner's tokens and does not
run it; any other shape fails, as do a template literal anywhere in the file and a component listed
twice in one section (JavaScript would keep only the last). Once a module's `index.ts` exists, its
`module.ts` must exist too. Neither `module.ts` nor `database.ts` may be re-exported. G3 fails when the manifests and the `events` contract differ in
either direction: a publish or handle edge in one and not the other, a component that is not in the
module, or an event listed twice. `module.ts` is imported only by its module's face and by
`main.ts`; G2 allows it no built-in. At start-up `seal()` compares the handlers actually registered
with the same manifests; at publish time `publish` refuses an event the manifest does not list for
the publisher it names (J05). Which code may hold which publisher is not checked yet (see "Known
limits" under Commons).

**SQL (G4).** An owner runs SQL only through the capability its module's factory hands it, as a
tagged template whose tag is a member named `sql`: `` db.sql`SELECT version FROM books WHERE id = ${id}` ``.
`${ … }` stands for a bound value, never a name. The tag is written exactly so: no type arguments
(`db.sql<Row>`), no alias (`const q = db.sql`), no brackets (`db['sql']`); any `.sql` not followed
directly by a backtick, and any `'sql'` string, fails. G4 reads every such template in `src/` (the
scanner keeps the raw text of templates tagged `.sql`) and:

- finds the tables after `FROM` (a comma list too), `JOIN`, `INTO`, `UPDATE`, `TABLE` and the `ON`
  of `CREATE INDEX`; each must be a table the file's owner has in `data`, or a name its own `WITH`
  defines. A `WITH` name may not equal a table in `data`. As a backstop for positions the extractor
  does not read, every word or `'…'` string in the SQL that equals a table in `data`, or starts with
  `sqlite_`, must also be the owner's. The owner is the file's component, or its module for the factory; `main.ts`, `commons`,
  `lending/index.ts` and `module.ts` own no table and may hold no `sql` template;
- fails on `ATTACH`, `DETACH`, `PRAGMA`, `load_extension`, a backslash (template text is raw; an
  escape would change the SQL at runtime), a `${ … }` where a table name goes, a quoted identifier,
  an SQL comment, a statement that does not start with `SELECT`, `INSERT`, `UPDATE`, `DELETE`,
  `WITH`, `CREATE TABLE` or `CREATE [UNIQUE] INDEX`, and more than one statement in a template
  ("SQL G4 cannot analyse");
- fails on `.exec` and `.prepare` (also `.exec?.(` and `['exec']`) anywhere except the module's
  `database.ts` (a value import of `node:sqlite` outside it is already G2's). Inside the factory,
  their argument must be a string literal, and G4 analyses it like a template, owned by the module.
  One exception (J06): the factory may hand the runtime capability a function in exactly the shape
  `(checkedSql: string) => db.prepare(checkedSql)`, which prepares text the capability has already
  checked. G4 cannot see that only the capability calls it; review does.

The static rules are a detector. Aliases the scanner cannot follow (`const { sql: q } = db`) are
caught at runtime: each capability belongs to one owner and checks every statement itself
(`src/commons/owner-sql.ts`, J06; four fresh security rounds in [J06](../reviews/J06.md)).

**In the .NET port (P9-2, #75).** The capability is `OwnerSql.Sql($"...")`: an interpolated string handler
(`SqlText`) hands the text and the values over apart, as the tagged template does, and the same checker
runs on the text that is executed (values become `?1`..`?n`). It is ASCII and culture-independent, and also
refuses control characters. The SQLite transaction is the driver's: after SQL rolls it back, every
later statement and the commit are refused, so nothing autocommits. A factory's own statements can be
neither transaction control nor more than one statement. Design, the five review rounds and the
follow-ups: [P9-2](../reviews/P9-2.md).

The factory's own SQL (creating tables, the outbox, receipts and dead letters) is in `database.ts`
and is owned by the module. The same rules run again at runtime inside the capability (J06).

## G5: how a flow is compared

**Built (J07-1, #103):** the log format, the comparer and its command line in
`tools/verify/flows.ts`, each rule proven able to fail by `flows.test.ts`. **Built (J07-2, #105):**
Node's recorder; the add-book-instance and duplicate-hold flow tests record their flow and compare it
inline (D45). **Built (J07-3, #111):** Node's patron-profile route `POST /profiles/{patronId}/holds`
in `lending/patronprofile/web` (`node:http`, G2); the route records the request before it reads the
body, and lending's root records patronprofile's `PlaceOnHold` to patron, so place-on-hold's test
sends the diagram's HTTP request and compares its log inline. **Built (J07-5, #116):** the compare
step after all app tests. The flow tests write their logs to one shared directory,
`<os temp dir>/library-flow-logs/<app>/<flow>.jsonl`, through the composition root (every other test
keeps a private directory); CI's Node job proves the checkout unchanged after the tests, then runs
`flows.ts --logs <dir> --app node=full`; the VM runner (r9) empties the directory when a check
starts, keeps it across stages, and ends with a `flows` stage whose apps and modes come from its
root-owned `apps.json`, so the checkout cannot switch the comparison off. **J07-4** adds C#: the .NET
job's `Flows (G5)` step proves the checkout unchanged as the Node job does (the job's own package feed
its one untracked entry), then runs `flows.ts --logs "$RUNNER_TEMP/tmp/library-flow-logs" --app
dotnet=from-use-case`; the VM runner (r10) runs the .NET tests with the temp directory the flows stage
reads, and its `apps.json` adds `"dotnet": "from-use-case"`.

**C#'s recorder (J07-4).** In `Library.Commons`: `FlowMessage(Sender,
Receiver, Kind, Name, Publication)`, the port `FlowRecorder { void Record(FlowMessage message); }` and
`FlowRecorders.None`; `DispatcherOptions` takes an optional `FlowRecorder? Recorder` (null records
nothing). `LibraryDependencies` takes an optional `FlowLogDirectory`; `LibraryApp.RecordFlow(flow)` throws
`InvalidOperationException` without one and `ArgumentException` for a name that is not `^[a-z][a-z0-9-]*$`,
and otherwise starts `<dir>/dotnet/<flow>.jsonl`, created empty at once, one line per record with exactly
`FlowRecord`'s keys in its order. It records at Node's four places, with the diagrams' names;
`CatalogueDependencies` and `LendingDependencies` take an optional recorder (the composition root always
passes its one). The writer is private in `Library/Main.cs` (D50); Commons formats the line
(`FlowRecords.JsonLine`, through OutboxJson's one JSON writer), since `Main.cs` may name no JSON type. C# does not compare inline: the three flow tests open the library with
the shared directory (`OpenTestLibrary(sharedFlowLogs: true)`) and call `RecordFlow` right before the
scenario, place-on-hold through the use case (`from-use-case`, D41); the `Flows (G5)` step compares.

**Node's recorder (J07-2).** A `FlowRecorder` port in `commons` (`record({ sender, receiver, kind,
name, publication })`; the modules require one, and the dispatcher defaults to a no-op; `flows.test.ts` holds its shape equal to `FlowRecord`
without `flow` and `seq`) records at four places only: the dispatcher, for each delivery,
immediately before its handler runs (so a call the handler makes comes after it, and a retried
delivery is recorded again); the module faces, for each command from outside (`AddBook`,
`AddBookInstance`, `CreatePatron`, `PlaceOnHold`, from `actor`); lending's root, for patron's
`FindAvailableBook` query to book; and patron's duplicate-hold policy, for `CancelDuplicateHold`.
`createLibrary({ flowLog: { dir } })` gives the app a log directory; `library.recordFlow(flow)` starts
`<dir>/node/<flow>.jsonl`, created empty at once (overwriting an earlier one), and adds `flow` and
`seq`; `close()` ends it. Without `flowLog`, `recordFlow` throws. The writer is a non-exported
function in `main.ts`, the one file G2 allows `node:fs` (D46); `node:path` stays refused, so the
path is joined by hand. The test support gives each test a fresh temporary directory and removes it
on `close()`. The module faces take the recorder as a required dependency; lending's root types it
through patron's dependencies, because it has no edge to `commons` (modules.md). A dispatcher test
pins the delivery rules: recorded before the handler, again on a retry, never for a delivery its
receipt skips or an event no handler takes.

Each app's recorder will wrap the command entry points of every use case, every port adapter, the
HTTP router and the bus, and write one record per message to `<logs>/<app>/<flow-name>.jsonl`
(`app` is `node` or `dotnet`; `java` later). A scenario ends when the outbox is drained.

| Key | Value |
|---|---|
| `flow` | The flow's name: the diagram's file name and the log's |
| `seq` | The record's line in the log, from 1 |
| `sender`, `receiver` | A participant (`catalogue`, `patron`, `book`, `dailysheet`, `patronprofile`), or `actor` for a call from outside the app; every diagram `actor X` is read as `actor` |
| `kind` | `call` for a diagram `->>` (a command, a query, an HTTP request); `event` for a `-->>` (one delivery of a published event) |
| `name` | The message as the diagram writes it: `PlaceOnHold`, `POST /profiles/{patronId}/holds` |
| `publication` | For an event, its id, shared by every delivery of one publication; `null` for a call |

One JSON object per line with exactly these keys (`FlowRecord` in `flows.ts`), for example
`{"flow":"place-on-hold","seq":4,"sender":"patron","receiver":"book","kind":"event","name":"BookPlacedOnHold","publication":"<event id>"}`.
A line that is not exactly that shape, including a `seq` that is not its line, fails at its line.

- **Dispatch is deterministic by design:** one dispatcher per module outbox, FIFO, and all handlers
  of an event finish before any event they caused is dispatched. So the order across deliveries is
  part of the contract.
- **Order within one delivery group is not.** Consecutive `-->>` lines with the same sender and
  event name are one publication delivered to several handlers; they are compared as a set. **A
  receiver that repeats starts the next publication** (D12): in `duplicate-hold`, the four
  `BookPlacedOnHold` lines are patron A's publication (to `book` and `dailysheet`, in any order),
  then patron B's, and A's must come first.
- Every flow also asserts **final state**: a correct sequence can still end in the wrong state.
- **Calls compare in strict order** (sender, receiver, name), and so does every publication against
  the calls around it.
- The comparison **stops at the first difference** and names the flow, the record, what the diagram
  expects (with its lines) and what was recorded; after it the two no longer line up.
- **What the log cannot show:** it has no patron identity, so in `duplicate-hold` B's whole
  publication before A's records the same as A's before B's. The comparer refuses B's starting
  before A's is complete; the final state (the book on hold by A) catches the swap.
- **Modes** (D41): `full` compares from the HTTP request on (Node). `from-use-case` (C# until D-2)
  drops the diagram's messages from an actor to a web participant and reads a call from a web
  participant as a call from `actor`. The web participants are the components with a `web` layer in
  [layers.md](../architecture/layers.md)'s table, today `patronprofile`. The `flows.webParticipants` setting supplies
  `WEB_PARTICIPANTS`, which `flows.test.ts` checks against that table row.

```sh
node tools/verify/flows.ts --logs <dir> --app node=full --app dotnet=from-use-case
```

For each app named, every log is compared with its diagram. A log whose flow no diagram names fails;
so do an empty log ("records nothing"), a file that is not `<flow-name>.jsonl`, and a missing pilot
log (`pilot: yes` in the flow's front matter: the pilot flows are tested in every app). Other flows
without a log are counted, not failed. Each difference prints as `FLOWS <app> <flow>: ...`, then
`design vs tests: <app> flows <tested>/<designed>`, where tested counts the designed flows that have
a log (a log that differs is tested and fails). The exit code is 1 on any failure. A named app whose
log directory does not exist prints `design vs tests: <app> flows 0/<designed>` and fails. Node's
tests may also call `compareFlow` inline (D45).

### Making sure the tests match the diagrams (all three apps)

- **The recorder, not the test, writes the evidence.** It sits in each app's dispatcher, module
  faces and composition root (in Node, `main.ts` writes the file) and writes one JSON line per
  message: flow, sender, receiver, message name, publication. G8 makes writing the log from a test
  hard to do by accident or by shortcut: it refuses a test that imports the recorder's writer (in
  Node also not exported), any built-in or package but the few a test needs to read, any `node:fs`
  function but `existsSync` and `readFileSync` (the test support also makes and removes its log
  directory), a relative import outside `src/`, `test/` and two verify tools, a file under `test/`
  that is not a regular `.ts` file, `node:test` other than a call of its default `test` (which also
  carries `run()`, which runs any file), a `declare`, a dynamic `import()`, and `process`, `globalThis`, `require` and
  `getBuiltinModule`, and `JSON` (the recorder writes each line with `JSON.stringify`). This is a
  detector, not a proof (as D37 says of the scanners): a test can still patch another global the
  recorder uses, reach a global by an obfuscated path (`global['process']`) or put a
  `@ts-expect-error` over a refused import; and it can open a module's database a second time and
  append an event the module never published, which the dispatcher then records as delivered. Those
  are for review to catch, and the final-state assertions stay.
- **One comparer for every language.** The log has one neutral format (the live view's, D21);
  `tools/verify` holds the only comparison code. Each app brings a recorder, not a comparer.
- **A flow diagram names a flow, not a file.** Its third line is `%% test: <flow-name>`, the file's
  base name (built, J07-1); each app maps the name to its own convention
  (`test/flows/<flow-name>.test.ts`, a `[TestMethod]` and a JUnit `@Test` named after the flow).
- **Checked both ways, per app.** A pilot flow whose log is missing in an app fails (the others are
  counted until their phase); a test that records nothing leaves an empty log, which fails; a log
  that no diagram names fails. Each app gets a line like the edge counts:
  `design vs tests: <app> flows <tested>/<designed>`.
- **Proven able to fail** before it is trusted (built, `flows.test.ts`): a reordered delivery, a
  missing event, an extra event, B's publication starting before A's is complete, an empty log, a
  log no diagram names, a malformed line and the wrong mode each fail with their expected message.

## Event delivery

- A change and the events it causes are written in **one transaction** in the owning module's
  database (outbox).
- Handlers receive events **at least once**. Each handler records a receipt keyed by
  `(eventId, handlerId)` in its own module's database, in the same transaction as its effects and any
  events it publishes. A repeat with an existing receipt is skipped.
- An outbox row is marked sent when **all** its handlers have committed.
- A failing handler is retried with backoff, up to 5 attempts, then the event is dead-lettered:
  today in the outbox row itself (its dead-letter column, J06); from P3 also in `*_dead_letters`,
  where the operator's replay and skip commands work. Later events for the **same publishing
  aggregate** are held until it is replayed or skipped. Held streams and dead letters are metrics with alerts
  (ADR 0006).
- Crash tests stop the dispatcher between handlers, after a handler's commit and before marking
  sent, and before a handler's commit. Each asserts no lost and no double effect.
- **Two dispatchers on one outbox** (concurrency test 2) take no claim or lease: both may see the
  same row. The guard is the receipt. Its insert fails on an existing `(eventId, handlerId)` (a
  primary key in SQLite), which rolls the second run's effects back, so an effect still happens once.

## Commons: bus, outbox, dispatcher

`src/commons` is pure code: no built-ins (G2), no database, no clock or random numbers of its own.
Storage, time and ids come in through ports, so every rule above is testable in memory. The face
`src/commons/index.ts` exports:

| Name | Shape |
|---|---|
| `DomainEvent` | `{ eventId, type, schemaVersion, occurredAt, aggregateId, causationId, correlationId, payload }` (ADR 0006) |
| `Manifest` | the `module.ts` literal: `{ publishes: { [component]: readonly string[] }, handles: { … } }` |
| `OutboxRow` | `{ seq, event, publisher: { module, component }, attempts }`; `attempts` maps a `handlerId` to the failed attempts recorded for it so far |
| `OutboxStore` | per module: `append({ event, publisher })` (stores a copy; a second row with the same `eventId` throws), `due(now)` (pending rows in append order, skipping rows whose next attempt is later, the later rows of their aggregate, and aggregates that are held), `markSent(eventId)`, `failed(eventId, handlerId, error, attempt, nextAttemptAt)` (records the attempt count and when the row is due again), `deadLetter(eventId, handlerId, error, attempt)` (also holds the publishing aggregate). An unknown `eventId` throws |
| `ReceiptStore` | per module: `has(eventId, handlerId)`, `record(eventId, handlerId)`, which throws `DuplicateReceiptError` when the receipt exists (a SQLite adapter maps its primary-key error to it) |
| `Transaction` | per module: `<T>(work: () => T) => T`; a handler's effects, its receipt and the events it publishes commit together. **Not reentrant:** calling a module's transaction while it is running throws `NestedTransactionError`, in every adapter (SQLite has no nested `BEGIN`; a use case a handler calls takes the open transaction, it does not open one) |
| `ModulePorts` | `{ manifest, outbox, receipts, transaction }`, one per module |
| `createBus({ modules })` | `modules` maps each module name to its `ModulePorts`, the one map both the bus and the dispatcher read. `subscribe({ handlerId, module, component, type }, handler)` where `handler(event)`; `seal()`; `isSealed()`; `publisherFor(module, component)`; `handlersFor(type)` (frozen, in `handlerId` order), `moduleNames()` (sorted) and `ports(module)`, which throw until `seal()` has passed |
| `createDispatcher({ bus, clock, maxAttempts })` | throws unless the bus is sealed. `dispatchOnce(): number`, the number of handler runs it started |

Rules the tests pin down:

- **Wiring is checked at start-up** (G3's runtime half). `seal()` throws `WiringError` listing every
  difference between the registered handlers and the manifests' `handles`, in both directions; any
  `handlerId` used twice; the same `(module, component, type)` registered twice
  (`duplicate registration: <Event> -> <component> (<module>)`); a handler for a module not in
  `modules`; and a module whose ports are incomplete (`missing port: <port> (<module>)`).
  `subscribe` after `seal()` throws. Nothing dispatches before `seal()` has passed: an unsealed bus
  would see no handlers and mark every row sent, losing it.
- **Publisher identity.** `publisherFor(module, component)` returns `publish(event)`, which throws
  `PublisherError` unless the module's manifest lists `event.type` under that component's
  `publishes`; otherwise it appends to that module's outbox, inside the caller's transaction.
  Module and component names are looked up as own keys only (`Object.hasOwn`), so `constructor`
  is an unknown name, not a crash.
- **Dispatch.** `dispatchOnce()` visits the modules in name order and, for each, takes the rows due
  when the pass starts (all modules are read before any handler runs, so an event a handler
  publishes, into any module, waits for the next pass), in that module's append order. For each
  row it runs the subscribed handlers in `handlerId` order, each in its own module's transaction.
  Inside that transaction it checks the receipt: with one, the handler is skipped; otherwise it
  runs and its receipt is recorded. A `DuplicateReceiptError` for this same `(eventId, handlerId)` means another
  dispatcher got there first: the effects roll back and it counts as delivered, not as a failure.
  One a handler raises for anything else is an ordinary failure. When every handler
  has a receipt, the row is marked sent.
- **Retries belong to the dispatcher.** A throwing handler's transaction is rolled back by the port.
  The dispatcher computes the attempt number from the row's `attempts` and the next attempt time
  from the injected clock: after the n-th failure, `now + 2^(n-1) × 100 ms` (100, 200, 400, 800).
  At attempt `maxAttempts` (5) it calls `deadLetter` instead of `failed`. Only those two counts
  are per `(event, handler)`; a retry reruns only handlers with no receipt.
- **Ordering is per publishing aggregate.** A row that did not complete holds its aggregate
  (publishing module plus `aggregateId`) for the rest of the pass, so no event overtakes an
  earlier one from the same aggregate; other aggregates and modules carry on. A dead letter holds
  the aggregate until an operator replays or skips it (P3).
- A row with no handlers is marked sent at once.
- **Adapters are tested against the port, not trusted.** In-memory adapters live in
  `test/support/`, not in `src/`. The rules a store must keep (append order, what `due` skips,
  attempts, dead letters, duplicate receipts, no nesting) are one contract suite in
  `test/support/port-contracts.ts`, run against the memory adapters now and against SQLite in J06.

**Known limits (J05).**

- Any code can call `publisherFor('lending', 'patron')`; nothing checks that the caller is that
  component, or that a handler publishes only through its own module (a publish into another
  module's outbox escapes the handler's transaction). A static check on `publisherFor` call sites
  is tracked in #19.
- A row's next attempt is the latest one scheduled for any of its handlers that is not
  dead-lettered, so backoff is per row; a handler that starts failing late may wait for another
  handler's longer delay.
- After a dead letter the handlers after it in `handlerId` order do not run for that row, and the
  aggregate stays held: replay and skip are operator commands (P3).
- An error from the stores' own bookkeeping (`failed`, `deadLetter`, `markSent`) ends the pass, as
  a crash would; the next pass repeats from the receipts. If `deadLetter` throws, that handler
  runs once more.
- Two components that publish the same `aggregateId` string in one module share a hold, which
  holds more than needed, never less.

## SQLite and the pilot slice (J06)

J06 puts the commons ports on SQLite and builds the pilot slice. Rulings (owner, 2026-11-27):

- **One copy of the delivery logic.** Each module's `database.ts` opens its database, creates its
  tables and prepares its statements as string literals naming its own tables (G4 reads them as
  owned by the module). It hands the prepared statements, as a small `Statement` port
  (`run`, `get`, `all`), to commons adapters that implement `OutboxStore`, `ReceiptStore` and
  `Transaction`. Commons holds no SQL text and imports no built-in. The SQLite adapters pass
  `test/support/port-contracts.ts` unchanged.
- **Outbox rows carry their delivery state.** `<module>_outbox` has the event, its publisher, a
  sent flag, the attempts per handler, the next attempt time and the dead letters per handler
  (JSON text columns). `due(now)` reads the unsent rows in `seq` order and applies the ordering
  rules (held aggregates, rows not yet due and the later rows of their aggregate) in commons
  code, so the rules are written once for every adapter. `lending_dead_letters` stays for the
  operator's replay and skip commands (P3).
- **Receipts.** `lending_receipts` serves every lending handler, keyed by `(eventId, handlerId)`
  as its primary key; the adapter maps the key violation to `DuplicateReceiptError`. `catalogue`
  handles no events, so its `ReceiptStore` is commons' refusing store: any call throws
  (`seal()` already guarantees no catalogue handler exists).
- **Transactions.** `BEGIN IMMEDIATE`, `COMMIT`, `ROLLBACK` come from the factory; the commons
  adapter refuses nesting with `NestedTransactionError`. Use cases never open a transaction: the
  dispatcher opens one per handler, and a module's facade opens one per command.
- **Runtime SQL capability.** Each owner (component, or the module for its own tables) gets
  `{ sql }`, a tagged template built by a commons function from the owner's table list. It checks
  every statement at run time with the same rules as G4 (owner's tables only, no `ATTACH`,
  `PRAGMA` or quoted identifiers, one statement, values only in `${}`), then runs it through the
  factory's statement port.
- **Manifests are complete.** G3 compares each module's `module.ts` with that module's whole part
  of the `events` contract, and `seal()` requires a handler for every `handles` entry. So J06
  lists every event, and `book` and `dailysheet` get real handlers for every event they handle
  (small state changes). The publishers of events outside the slice (checkout, return, expiry,
  overdue) come in P4 and P5; until then nothing publishes them.
- **Not in J06:** the `patronprofile` HTTP endpoint and the G5 recorder (J07; J06's flow tests
  drive `patron`'s application API and assert final state only), the version-conflict test with
  two dispatchers (J07), and replay or skip of dead letters (P3).

| Job | Builds | Done when |
|---|---|---|
| J06-A | Commons SQLite adapters over the `Statement` port, the refusing receipt store, the runtime SQL capability | The port contract suite passes on SQLite unchanged; the capability refuses `ATTACH` and another owner's table |
| J06-B | `catalogue`: database factory, `AddBookInstance`, `module.ts` | Adding a copy persists it and appends one outbox row in one transaction |
| J06-C | `lending`: database factory, `patron` (`PlaceOnHold`, policies, `CancelDuplicateHold`), `book` (state, `BookDuplicateHoldFound`), `module.ts` | Policy and duplicate tests pass through the ports |
| J06-D | `dailysheet`, `main.ts` wiring, flow tests for the three pilot flows (final state) | Each flow's final state holds; the stale-view duplicate ends with A holding the book |

## Concurrency: two different tests

1. **Stale view, deterministic.** Two patrons place a hold while the dispatcher is paused. Draining
   produces the duplicate and its compensation ([flow](../architecture/flows/duplicate-hold.md)).
   No race is involved, so it runs once.
2. **Version conflict, real.** Ordering is guaranteed per *publishing* aggregate, so A's and B's
   `BookPlacedOnHold` (from two patron aggregates) may be handled at the same time by two
   dispatchers. Both then write the same row: **`books`, guarded by its `version` column**. The test
   runs two dispatchers on two connections, with a barrier in the book repository after the read and
   before the write (5 s timeout). The second write must fail with `AggregateRootIsStale`, retry
   (at most 3 times), re-read, and end in the same final state as test 1.

Flow tests (G5) always run with one dispatcher per module, so their order is deterministic; test 2
asserts final state only.

## Test layers

| Layer | Scope | Database |
|---|---|---|
| Domain | One aggregate or policy; no I/O | none |
| Application | One use case through its ports, in-memory adapters | none |
| Module | A module through its `index.ts` | SQLite, temporary file |
| Flow (G5) | Several components; real bus, outbox and dispatcher | SQLite |
| HTTP | Patron profile routes over `node:http` | SQLite |
| Gates | G1–G6 against `src/` and their fixtures | — |

Every ported test names its Java source in a comment.

## In CI

`.github/workflows/ci.yml` (D18) runs on every pull request and on `main`: one job on GitHub-hosted
`ubuntu-24.04`, read-only, no secrets, using only `actions/checkout` and `actions/setup-node` at the
SHAs on the approved list, with Node 24.22.3 as in the worker VM. It installs the one dev dependency
with `npm ci --ignore-scripts`, checks `tsc.js`, `_tsc.js`, and (V-6, addendum 6.13) `typescript.js` and its
`package.json` against the hashes the TypeScript review pinned, and runs the three stages the VM's `repo-tool check all` runs: the tests, `tools/verify/all.ts`
(G1-G4, G6 and G8), the .NET build-file gate and `tsc --noEmit --strict`, each under `--disallow-code-generation-from-strings`. A merge
requires both jobs, `check` and `dotnet`, on a branch up to date with `main` (the repository's OpenTofu settings:
`check` since 2026-11-28, `dotnet` since 2026-11-29).

**Secrets (V-5, D52).** The `check` job's first step scans the commits of every pull request (its base
to its head) and of every push to `main` (the commits it adds) for secrets with gitleaks 8.30.1,
downloaded from its release and checked against the sha256 the review recorded (its releases are
unsigned; [review](../security/gitleaks-review.md)). `scripts/ci/secret-scan.sh` is repository code, so
the step checks it against its own pinned sha256 before it runs, as it checks the compiler. The script
fails closed, because gitleaks itself prints "no leaks found" and exits 0 when git fails (upstream #1981,
#2129): the range must hold at least one commit (a push that adds none, such as a rewind, fails rather
than passes unscanned), any error line fails the step, the findings print redacted (the logs are
public), a `.gitleaks.toml`, a `.gitleaksignore` or an inline `gitleaks:allow` cannot suppress a
finding, and git reads no attributes from the checkout (so a `.gitattributes` line such as `-diff` or
`binary` cannot hide a file; review P1-1) and shows every file as text. Its limits: it detects a secret
after it is public, it does not prevent it (GitHub's secret scanning and push protection are on as
well, and the lead scans with the same version before every first push); pushes to other branches
without a pull request, tags and commit messages are not scanned; a secret added only in a merge's
conflict resolution is not scanned; gitleaks' default config skips some paths (images, PDFs, office
files, lock files, `node_modules`) and a default rule must know the secret's shape; and a pull request
from a fork could change the workflow itself, so `.github/**` changes are read by a person. **`main`'s protection**
(GitHub settings, read 2026-11-30): a pull request (no approving review is required by the setting;
the owner gives the word to merge), `check` and `dotnet` green on a branch up to date with `main`, no
force-push and no deletion, for administrators too.

A second job, `dotnet` (#45), builds and tests `apps/dotnet` under the conditions of the .NET and NuGet
reviews: it runs the build-file gate before any `dotnet` command, downloads the SDK 10.0.404 tarball and the
15 reviewed packages and checks each against its pinned SHA-512 (no `setup-dotnet` action, a feed folder that
must not come from the checkout), builds with the fixed command line in a fresh home, checks that the native
SQLite in the output is the reviewed 3.54.0 build, and runs the tests with `dotnet exec`, accepting only a
final summary that reports the exact count from `tools/verify/expected-tests.json`, all passed. Test code
could print such a summary itself, so this is best-effort (D28). Then its `Flows (G5)` step (J07-4) compares
every C# flow log with its diagram, from the use case on, after the same checkout proof as the `check` job's. Unlike the worker VM, CI does not scan the
built assemblies: test code runs in a job with no secrets and a read-only token, and the lead's read of every
patch is the control for what it does. No job restores a cache.

## Who may change a contract

Here: the owner, and an independent AI review must agree. In a team: each module's contract file is
owned by that module's team (CODEOWNERS), and the platform team owns `tools/verify/`; an
architecture change needs both.
