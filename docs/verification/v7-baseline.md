# V-7 migration baseline

The verification engine currently embeds **72 distinct core spellings** across 23 production TypeScript files. The table counts each spelling once. The inventory also includes ordered ownership relationships, permission grants, file scopes, exceptions and build pins. Paths and line numbers in the table refer to the revision in [the source manifest](../../tools/verify/migration/oracle.json).

| Group | Count | Every current spelling | Main source |
|---|---:|---|---|
| Architecture IDs | 9 | `main`, `commons`, `catalogue`, `lending`, `root`, `patron`, `book`, `dailysheet`, `patronprofile` | `layout.ts:11-117`; `g3-events.ts:10-18`; `g4-data.ts:276-282` |
| Layer IDs | 4 | `domain`, `application`, `infrastructure`, `web` | `layout.ts:12`; G1/G2 and C# layer checks |
| Flowchart selectors | 5 | `modules`, `lending-components`, `layers`, `events`, `data` | G1-G4, `extract.ts`, `dotnet-extract.ts` |
| Node layout basenames | 4 | `main.ts`, `index.ts`, `database.ts`, `module.ts` | `layout.ts`; G1-G3; `extract.ts`; `g8-standards.ts:309,331,491-492` |
| C# project, namespace or assembly names | 5 | `Library`, `Library.Commons`, `Library.Catalogue`, `Library.Lending`, `Library.Tests` | `dotnet-extract.ts:31-35,280-291`; build-file pins and internals rule |
| C# module display names | 2 | `Catalogue`, `Lending` | `dotnet-extract.ts:51-54` |
| C# path-pattern atoms beyond the names above | 2 | `Commons` (excluded namespace segment), `Database.cs` (factory filename suffix) | `dotnet-build-files.ts:471,519`; `dotnet-extract.ts:127` |
| C# component folders | 4 | `Book`, `Patron`, `DailySheet`, `PatronProfile` | `dotnet-extract.ts:39-44` |
| C# layer folders | 4 | `Domain`, `Application`, `Infrastructure`, `Web` | `dotnet-extract.ts:59-64` |
| C# application and test basenames | 13 | `CatalogueModule.cs`, `LendingModule.cs`, `CatalogueDatabase.cs`, `LendingDatabase.cs`, `TestAccess.cs`, `Main.cs`, `Tables.cs`, `StatementStores.cs`, `SqlText.cs`, `OwnerSql.cs`, `SqliteDatabase.cs`, `TestLibrary.cs`, `Program.cs` | extractor special files; build-file placement and pins; `dotnet-tests.ts:26` |
| Node API spellings | 8 | `manifest`, `publishes`, `handles`, `sql`, `exec`, `prepare`, `checkedSql`, `openFlowLog` | `g3-events.ts:133-157`; `source.ts:282-296,457-536`; `g8-standards.ts:32` |
| C# API spellings | 12 | `Manifest`, `Publishes`, `Handles`, `All`, `CreateOwnerSql`, `SqlText`, `AppendLiteral`, `AppendFormatted`, `SqliteDatabase`, `Exec`, `Prepare`, `Open` | extractor manifest/table/SQL readers; `dotnet-build-files.ts:466,529-550` |

## Where the remaining policy lives

| Policy | Step 1 data |
|---|---|
| Node and C# roots, module and component order, layers, file scopes, built-ins and flow participants | [Library bindings](../../tools/verify/config/library.json) |
| Protected .NET build inputs, package approvals and C# placement | [17 file pins, 15 packages including four direct grants](../../tools/verify/config/dotnet-build.json) |
| Test-name parity exceptions | [Nine exact titles in three reason groups](../../tools/verify/config/parity-exceptions.json) |
| Rule summaries and motivations | [63 records](../../tools/verify/config/rule-notes.json). The engine owns rule IDs and classifications. |
| Clone exceptions and expected application test counts | [Nine G6 records](../../tools/verify/duplicates-baseline.json) and [the runner interface](../../tools/verify/expected-tests.json) retain their existing paths. |
| Event IDs, table IDs and flow messages | [The architecture diagrams](../architecture/README.md) remain authoritative. |

The census tracks eight more spellings in advice and provenance: `db`, `Clock`, `IdGenerator`, `Tables`, `bookType`, `BookType`, `capability` and `Sql`. For example, the C# table-list reader recognizes the `All` property shape regardless of the enclosing class name.

## Comparing the implementations

Step 1 records the answers of the original gates before moving a consumer. The [disk corpus](../../tools/verify/migration/corpus.ts) enumerates the real apps and all 199 fixture files. The VM recorded 1,188 named calls on these inputs. The [original output digests](../../tools/verify/migration/outcomes.json) bind each case ID to its ordered return value or refusal. Paths are relative to the same checkout in the VM and CI. The [source manifest](../../tools/verify/migration/oracle.json) identifies the implementation that produced the answers.

The existing test suites also exercise temporary trees, logs and literal inputs. Their [VM inventory](../../tools/verify/test-support/inline-cases.json) records 715 calls across 18 suites. When a reader moves, supply its independent configured implementation to the [comparison harness](../../tools/verify/test-support/gate-cases.ts) and run it alongside the original on the same inputs. A changed diagnostic, error class, line or result order must surface even when the violation count is constant. Keep the original readers available until the switched production entry points pass these comparisons.

The config reader expects a stable, trusted policy tree for the whole read. It validates each path component and each document's keys, types and references. A production consumer needs a stable checkout for this read or its own verified snapshot. The standalone pre-build adapter uses the digest-verified snapshot described below. The VM's own build target and pins remain independent. The Library adapter compares the configured .NET root and project with CI's build selection. A subsequent migration must preserve the CLI's existing behavior on partial checkouts.

Steps 2 and 3 introduce the Node and C# readers. Step 4 moves the remaining policy. Step 5 switches the CLI and checks both implementations on that revision. Step 6 retires the legacy path after review. The renamed-domain fixture, configuration rejection tests and independent failure controls continue to run after retirement. Track the migration in [#156](https://github.com/Stig-Johnny/library-modular-monolith/issues/156).

## Step 2 · Node gates

The [configured Node entry point](../../tools/verify/configured-node.ts) reads the layout, G1–G4 rules and model from validated repository policy. Its report checks that the contract catalog contains the configured IDs before it checks for source files or applies a rule filter. Module diagrams appear in policy order, including a separate component diagram for each nested module. The production CLI still calls the original Node gates.

The [disk comparison](../../tools/verify/migration.test.ts) checks 1,152 Node cases against both implementations and keeps all 1,188 original results pinned. Eight inline suites compare 210 calls on the two paths. Two input hashes changed in the 715-call inventory. The report test receives four relocated SQL clone-exception paths, and an import test reads the edited `imports.ts` as source text. Both suites retain their original cases, counts and assertions. The four G6 entries retain their original token fingerprints, reasons and expiry dates.

The two scanner paths share the approved parser and tree traversal. To check changes that could affect both paths equally, the worker VM ran the Step 1 scanner on the same bytes from 79 real Node files, 199 fixture files and 34 verifier files. The [reference digests](../../tools/verify/migration/reader-results.json) cover every input and the complete ordered tokens, scans or refusals for all 289 TypeScript files in those groups. A separate [live comparison](../../tools/verify/live-verifier.test.ts) discovers all current verifier TypeScript sources and tests, including the files Step 2 introduced. The [source wiring manifest](../../tools/verify/migration/step2-wiring.json) identifies the eight original files adapted to share grammar, traversal or output formatting.

The [newsroom tests](../../tools/verify/configured-node.test.ts) supply independent expected edges and findings for renamed paths, faces, manifests, SQL methods and contracts. On Library fixtures, changing one setting at a time exposes a different G1 face, G2 filesystem grant, G3 declaration or G4 checked parameter. Each test checks both the affected finding and the difference reported by the comparison harness. The [transaction policy test](../../tools/verify/config-transactions.test.ts) also checks that only transaction boundaries can be selected as factory exemptions.

## Step 3 · C# gates and build policy

The [configured C# entry point](../../tools/verify/configured-dotnet.ts) selects its source and test roots, project and component namespaces, manifests, SQL ownership and source-placement rules from repository policy. The extractor emits one component diagram per nested module. The Library compatibility API retains its four original diagrams. The main CLI still uses the original C# policy and test-name parity checks.

The worker VM recorded the [complete original outcomes](../../tools/verify/migration/csharp-outcomes.json) of **220 existing calls** before any C# gate changed. These include real source trees, generated projects, test permissions, package and lock files, pins and ancestor directories. The two paths directly compare 208 policy-sensitive calls. The other 12 exercise shared C# grammar and string decoding against the original measurements. Three C# real-tree comparisons bring the disk total to 1,155. The original 1,188 disk outcomes, 715 inline case identities and Step 2 scanner digests are retained. The eight verifier inputs edited since Step 2 are preserved as inert text for its scanner replay. The live comparison reads the current source for all eight.

The newsroom fixture uses its own C# names, source roots, project files and test-support permissions. Its expectations cover extraction, build placement and zero, one or multiple nested modules. Changing the C# root-edge allowance exposes a difference in the C# model while the Node gate continues to report its original finding. The pre-build grammar also retains its letters-only factory and internals rules for projects outside the declared module catalog.

The [standalone build gate](../../tools/verify/dotnet-build-files.ts) checks the selected root and pinned test project before checking for an optional source tree. Its [repository adapter](../../tools/verify/repository-build-target.ts) opens the policy directory by descriptor and verifies both JSON documents against SHA-256 digests before parsing the same bytes. A test replaces the directory name between the two reads. The second document still comes from the original directory. Changes to either document require updating its reviewed digest. The verification command and build each select their own target, and the worker independently checks the copy it builds against its own protected pins.

The [command-line test](../../tools/verify/build-target-cli.test.ts) runs the actual pre-build entry with no TypeScript package installed. A partial checkout with matching policy checks the ancestors. With the real app present, an alternate root fails whether it is missing or contains a complete copy. The test also removes the target project from the protected pins, observes refusal and restores the valid configuration.

## Step 4 · Flows, test permissions, parity and reports

The worker VM captured the ordered results and refusals of 172 original calls on the merged Step 3 gate sources. Six suites cover the aggregate command, G5 recordings, G6 clones, G8 test permissions, rule classifications and Node/C# test-name parity. Each result includes its original input identity. Only the exact checkout prefix and directories allocated by a test are replaced when hashing results. The [outcome file](../../tools/verify/migration/policy-outcomes.json) comes from that independent run.

The [configured command](../../tools/verify/configured-verification.ts) selects the source, test, contract and clone roots from policy. Its normal and worker-filtered stdout and exit codes are compared with the original command on the real repository. The tests also exercise worker-only failures, missing sources and invalid arguments. Rule notes can change wording while all 63 IDs, their order and the three worker classifications remain fixed. The disk comparison now covers 1,165 of the 1,188 original results directly. The remaining 23 exercise shared contract grammar.

The existing flow command reads each runtime’s recordings once and checks both readers against those same entries. Node uses full HTTP flows and the C# comparison starts at the use case. An independent newsroom sequence covers both modes, a missing delivery and a changed web participant. G8 tests withdraw individual file and tool permissions and exercise renamed faces and the flow writer. Test-name parity includes removed and stale exceptions, unreadable titles and computed names. The clone comparisons use identical input trees and dates on both paths, including the complete reviewed set of nine exceptions and their fingerprints. No clone exception was added or moved.

The [wiring manifest](../../tools/verify/migration/step4-wiring.json) records the changes to the original gates. The scanner replay preserves the original bytes of each changed input. One inline case reads the implementation of `imports.ts` as its input, so it replays the original file and checks the current file’s imports separately. Both readers also scan the current verifier sources. The production gate switch is planned for Step 5.

## Step 5 · Production switch

The production aggregate, model generator, Node and C# public gate functions, G5 comparison and .NET pre-build check bind to the reviewed repository data. The [repository adapter](../../tools/verify/repository-config.ts) reads the four policy documents from an open directory and authenticates each buffer before parsing it. The standalone .NET check uses the two authenticated build documents. G5 needs only the authenticated Library document. The pre-install lockfile gate retains its independent package and parser checks.

The original Step 4 readers used by the harness live in [fixtures/v7-legacy](../../tools/verify/fixtures/v7-legacy). The [archive manifest](../../tools/verify/migration/step5-oracle.json) identifies the original and relocated sources. The original layout and scanner bindings remain separately callable at their existing paths. The old and configured scanners share the one approved TypeScript loader. The 199 behavioral fixture files are counted separately from the executable oracle. The tests inventory the contents and hash of every archived module. The live comparison exercises the exported production API, and both forms of the production aggregate command are compared with the old gate reports.

The isolated command tests change policy in a disposable checkout. Moving the source and contract directories changes the output of the aggregate and model commands. The public scanner and import graph report the SQL method spellings from policy. Their TypeScript result types accept those spellings as strings. The public module list also accepts a renamed domain ID. The Library configuration continues to return its original method names and module IDs. A changed web participant changes the G5 report on the same recordings. A modified build pin with a matching reviewed policy digest fails on the protected file itself. Changing a C# namespace permission changes the finding through the shipped facade. The original clone exception paths and fingerprints remain in place.

Step 6 removes the migration-only readers after the switched revision passes its worker and CI checks and receives merge approval.
