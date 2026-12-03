# How the gates read source code

Use this reference when a file, declaration or SQL statement is rejected. For an example of a gate failure, see the [verification guide](README.md#reading-a-failure).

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
The paths below are relative to `apps/node/`. The C# layout follows the same architecture with different file conventions. [Port layout](../adr/0008-dotnet-port-layout.md)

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

A peer component or foreign domain type is named explicitly in code or with a type alias such as
`using PatronId = Library.Lending.Patron.PatronId;`. A namespace alias can hide a later dependency, so
project aliases name types. A peer exposes public namespace-level types. A name shared by public and
internal generic declarations stays private to its component. The module root wires its own internal
adapters. Only the application entry may open a foreign module's database. SQL capabilities are internal
to the owning assembly and its tests. [ADR 0008](../adr/0008-dotnet-port-layout.md)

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
`module.ts` must exist too. G1 rejects direct re-exports of `module.ts` and `database.ts`, including a local export of an imported binding under another name. Review checks indirect value flow through objects or functions. G3 fails when the manifests and the `events` contract differ in
either direction: a publish or handle edge in one and not the other, a component that is not in the
module, or an event listed twice. `module.ts` is imported only by its module's face and by
`main.ts`; G2 allows it no built-in. At start-up `seal()` compares the handlers actually registered
with the same manifests; at publish time `publish` refuses an event the manifest does not list for
the publisher it names (J05). Both source gates reserve the publisher factory name. A call must supply its file’s two literal owner names. The C# lending module wires the patron publisher. The [grants](../../tools/verify/config/library.json) list all six sites.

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

G4 checks tables inside grouped joins, comma lists and subqueries. As at runtime, only the leading `WITH` supplies temporary table names. Only `WINDOW name AS (` starts a window clause. SQLite metadata names (`dbstat`, `bytecode`, `tables_used`), connection counter calls (`changes()`, `total_changes()`, `last_insert_rowid()`) and control characters other than tab, LF and CR are refused. Each runtime checks SQL independently. Query execution time is outside the ownership guarantee. Review recursive CTEs for a finite input and a termination condition.

The Node source gate reserves the SQLite driver names `allowExtension`, `enableLoadExtension` and `loadExtension`, even in the factory. Leave extension support at the driver's disabled default. Four conservative cases are intentional:

- Use `re.test(value)` for a boolean match or `value.match(re)` for captures. G4 treats every `.exec` as a database call.
- Bind a text value that happens to equal another owner's table name. The ownership backstop also checks SQL string literals.
- Inspect the SQLite version in toolchain tests. G4 reports a reserved SQLite function when it sees `sqlite_version()`.
- Write factory DDL as a string literal passed to `.exec`. G4 requires this shape for factory calls, including SQL without substitutions.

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
