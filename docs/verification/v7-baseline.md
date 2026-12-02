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

The config reader expects a stable, trusted policy tree for the whole read. It validates each path component and each document's keys, types and references. Before connecting any production consumer, demonstrate that the policy directories and files cannot change during its read, or supply an immutable snapshot. The VM's own build target and pins remain independent. The Library adapter compares the configured .NET root and project with CI's build selection. A subsequent migration must preserve the CLI's existing behavior on partial checkouts.

Steps 2 and 3 introduce the Node and C# readers. Step 4 moves the remaining policy. Step 5 switches the CLI and checks both implementations on that revision. Step 6 retires the legacy path after review. The renamed-domain fixture, configuration rejection tests and independent failure controls continue to run after retirement. Track the migration in [#156](https://github.com/Stig-Johnny/library-modular-monolith/issues/156).
