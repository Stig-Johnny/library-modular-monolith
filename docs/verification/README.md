# Verification

The Node and C# apps follow the same architecture diagrams. CI checks whether the code uses the dependencies, sends the messages and accesses the tables those diagrams allow. If a check fails on your PR, start with the first finding in the failing job.

## Reading a failure

Here is a real finding from a deliberately broken test project:

```text
G2 src/catalogue/domain/a.ts:1: built-in not allowed in domain: node:fs
```

Look for the `node:fs` import. `G2` means a layer broke an import rule. The domain layer holds business rules and cannot read the filesystem. If the code needs file contents, read them at an allowed entry point and pass the data to the domain. The [layer contract](../architecture/layers.md) lists the permitted dependencies. The [broken fixture](../../tools/verify/fixtures/g2/domain-uses-fs/src/catalogue/domain/a.ts) shows the import that triggers this finding.

## Gates

| Check | What to look for first |
|---|---|
| G1 · Modules | An import crosses a module boundary or reaches past its public entry point. Check the [module diagram](../architecture/modules.md). |
| G2 · Layers | A layer imports code or a built-in it cannot use. Check the [layer contract](../architecture/layers.md). |
| C4 · Containers | An app directory with committed files is missing from the diagram, a box names an absent app, or its entry file differs from the code. |
| G3 · Events | The publisher or handler in a module’s manifest differs from the [event diagram](../architecture/events.md). A wiring file requests another component’s publisher. At startup, the app also checks the registered handlers. |
| G4 · Data | SQL uses a table owned by another component, or the gate cannot read the statement. Check the [table owners](../architecture/data.md). |
| G5 · Flows | A pilot recording is missing or its first differing message identifies where execution diverged. Open the corresponding [sequence diagram](../architecture/flows/). |
| G6 · Clones | Two source locations repeat 60 or more normalized tokens. The finding points to the pair. Check the [existing waivers](../../tools/verify/duplicates-baseline.json) for scope and expiry. |
| G7 · Types and tests | Read the strict TypeScript error, C# build diagnostic or failing test assertion. See the [domain policy checks](#g7-domain-policy-checks) for coverage and mutation findings. |
| G8 · Code standards | The report gives the file, line and message. Match the message to a G8 row in the [standards table](../code-standards.md#what-the-gates-check) to find the rule ID and its classification. |
| DOCS · Front matter | Every Markdown page under `docs/` needs non-empty, top-level `title` and `status` keys, the two keys the existing pages already use. Run `node tools/verify/frontmatter.ts` to list the pages without them. Report-only for now (issue #195): the CI step lists them and passes; after the first month it runs with `--fail`, which fails on any listed page. |
| DOCS · Links and anchors | Run `node tools/verify/links.ts` to check relative links, images and reference definitions in `docs/` and the root README. The offline check verifies paths and Markdown anchors and skips external URLs. CI reports findings for the first month (issue #196). Switch to `--fail` after that to fail on any finding. |
| DOCS · Decision records | Run `node tools/verify/decisions.ts` to check unique decision IDs, reciprocal supersession references and the status of superseded ADRs. CI reports findings for the first month (issue #197). Switch to `--fail` after that to fail on any finding. |
| DOCS · Generated blocks and line numbers | Run `node tools/verify/generated-blocks.ts --check` to compare generated blocks and find line numbers in prose. CI reports findings for the first month (issue #198). Switch to `--fail` after that to fail on any finding. |
| DOCS · Review dates | Run `node tools/verify/freshness.ts` to list structural problems and overdue pages separately. CI runs in report mode for the first month. A separate pull request enables `--fail` for structural problems only (issue #199). |
| DOCS diagrams | Run `node tools/verify/diagrams.ts` to check diagram markers, opening types and closing fences. CI reports findings for the first month. A separate pull request enables `--fail` for structural problems (issue #200). |

<!-- generated:rule-kinds -->
**Rule kinds (D52):** 70 design and 3 worker rules.
<!-- /generated:rule-kinds -->

When investigating a failure, `node tools/verify/all.ts --without worker` shows the design findings and reports how many worker findings it dropped. Run repository commands in the worker VM or CI.

## Review dates for hand-maintained pages

Add these top-level front matter keys when a page's claims need a human check against their sources.
The scan covers `docs/`, the root README and `AGENTS.md`. In `AGENTS.md` the dates cover
“Where the work stands.”

- `owner` names the repository role responsible for the review, such as `lead`.
  [CODEOWNERS](../../.github/CODEOWNERS) identifies the repository's merge authority.
- `checked_on` is the recorded date the page was checked against its sources.
- `review_by` defaults to 30 calendar days after `checked_on` for status pages and 90 for reference
  pages. Use `YYYY-MM-DD` for both dates. A page becomes overdue the day after `review_by` in UTC.

`--fail` exits with status 1 only when review metadata is incomplete, a date is invalid, or
`review_by` precedes `checked_on`. Overdue pages are always report-only.

On Mondays at 06:00 UTC, the [freshness workflow](../../.github/workflows/docs-freshness.yml) uses
`--json` to open or update one issue titled **Docs past their review date**. The report includes
overdue pages and illustrative diagrams. To clear an entry, check it against its sources, correct
any outdated claims, and update `checked_on` and `review_by`. The next run closes the issue with a
comment when the list is empty. The workflow can also run on demand from the default branch.

## Diagram markers

The diagram check scans fenced Mermaid blocks in `docs/` and all root Markdown pages.
Gated contracts use `%% contract: <id>` as specified in the [contract format](../contract-format.md).
For other diagrams, add a single comment inside the block using this field order and spacing.

`%% illustrative: owner=lead; checked_on=2026-11-26; review_by=2027-02-24`

Use the same calendar dates and UTC overdue rule as page reviews. The owner is `lead` or `owner`.
Schedule the review 90 calendar days after `checked_on`, or earlier if needed. Base `checked_on`
on a recorded review or check the diagram against its sources before setting it.
Overdue diagrams are report-only, including with `--fail`. The weekly issue gives the comment's line.

## Generated blocks and source references

Put each marker on its own line. Use the same generator name in both markers and leave the body to
the generator. Keep blocks separate.

```markdown
<!-- generated:rule-kinds -->
<!-- /generated:rule-kinds -->
```

- `rule-kinds` counts design and worker rules in the register.
- `docs-rules` fills the DOCS rows of the standards table from the register and rule notes.
- `architecture-flows` counts the sequence diagrams and their pilot flags using the G5 reader.
- `domain-policy` reads the coverage threshold and mutation scenarios from the policy used by G7.

Run `node tools/verify/generated-blocks.ts --write` after changing those inputs. It rewrites stale
blocks in place and exits with an error if findings remain. For a table, place the markers
around the whole generated table, including its header.

Use source symbols or Markdown headings in prose. The check scans the root README and `docs/` for
file-and-line references and numbered line phrases. It skips fenced examples, inline code, generated
blocks, front matter, HTML comments and URLs to other repositories. For a historical citation that needs its original line number, add
`<!-- allow-line-number: reason -->` on the same line, with a reason that identifies the record.

## Decision records

ADRs in `docs/adr/` use the four-digit number at the start of the filename, and decisions in
`docs/decisions-log.md` use the D-ID in the first table cell. Use either ID form when referring
to a record in either document.

- In ADR front matter, add `supersedes: [0001, D1]` to name one or more old decisions and
  `superseded_by: D2` to name the decision that replaces this one. Start the old ADR's
  `status` with `superseded`, including for partial changes.
- In the log, append `<br>**Supersedes D1, 0001**`, `<br>**Superseded by D2**` or
  `<br>**Superseded in part by D2 (scope)**` to the **Decision** cell. Any marker can end
  with a parenthesized scope before the closing bold delimiter. Separate IDs with a comma and space.

Update both records together. The check reads these markers and front matter keys. Historical prose
in the log can still explain which part changed.

## Intended vs actual (D13)

A line such as `design vs code: modules 6/6 edges built` counts connections in the diagram that the code implements. A designed connection can wait for a later feature. An implemented connection absent from the contract fails its gate. To see the individual connections, the worker can run the [model extractor](../../tools/verify/extract.ts) and compare its generated diagrams with the originals.

## G7 domain policy checks

<!-- generated:domain-policy -->
Each Node domain file needs 90% line coverage. The 4 patron policy checks cover restricted-book (S4), five-hold (S6), overdue-at-branch (S7), open-ended-hold (S9).
<!-- /generated:domain-policy -->

Run `npm test` with the reviewed Node toolchain to check every TypeScript file under a domain folder. A file missing from Node’s coverage report counts as zero. The [coverage reporter](../../scripts/ci/domain-coverage.mjs) names each file below the threshold.

Run `npm run test:policies` for the [mutation smoke test](../../scripts/ci/policy-mutations.mjs). It changes one condition at a time in a temporary copy. Each scenario must pass on the original and fail an assertion on its own mutant. A surviving mutant identifies the scenario whose assertions need attention. CI runs both checks.

## G5: how a flow is compared

Both recordings start at the HTTP request when the diagram includes one. G5 reports the first mismatch with the expected and recorded messages. For example, when a hold publishes an event to two handlers, either handler may receive that publication first. Both deliveries must finish before the next publication starts. The flow test also checks which patron holds the book at the end. [Duplicate-hold diagram](../architecture/flows/duplicate-hold.md) · [Log format and comparison rules](flow-recordings.md)

<a name="making-sure-the-tests-match-the-diagrams-all-three-apps"></a>

### Where the recording comes from

The Node and C# applications write their own recordings during the tests. CI compares the recordings after testing. Each pilot diagram needs a log for each app. The Java original is a reference for the ports. [Flow comparison tests](../../tools/verify/flows.test.ts)

## In CI

The `Java extractor toolchain` job checks the reviewed Temurin archive, compiler version and tree API for P10. The extractor itself is planned. [JDK review](../security/java-toolchain-review.md)

Open the failed job’s log. In `check`, look for the secret scan, architecture gates, strict types, Node tests or flow comparison. In `dotnet`, the build-file gate verifies the protected inputs before the SDK builds the test project. The job then checks the exact test count and compares the C# recordings. Both jobs must pass on the reviewed commit before merge. The worker VM runs the full suite with `repo-tool check all`. [CI workflow](../../.github/workflows/ci.yml) · [Reviewed build policy](../../tools/verify/config/dotnet-build.json)

## Who may change a contract

If a feature intentionally changes a dependency, event, table owner or flow, change the diagram in the same PR as the code. A contract change needs the owner’s agreement and an independent AI review. [Architecture decisions](../adr/0004-diagrams-are-the-contract.md)

## Reference

| When you need… | Read |
|---|---|
| <a name="contract-grammar-v1"></a>The accepted diagram syntax | [Contract grammar](source-rules.md#contract-grammar-v1) |
| <a name="source-layout-what-g1-and-g2-read"></a>Where to put a Node file | [Source layout](source-rules.md#source-layout-what-g1-and-g2-read) |
| <a name="the-c-app-p9-6"></a>C# layout, test permissions or test-name parity | [The C# app](source-rules.md#the-c-app-p9-6) |
| <a name="code-shapes-g3-and-g4-read"></a>Manifest and SQL examples | [Code shapes G3 and G4 read](source-rules.md#code-shapes-g3-and-g4-read) |
| <a name="event-delivery"></a>How a failed handler retries | [Event delivery](../runtime.md#event-delivery) |
| <a name="commons-bus-outbox-dispatcher"></a>How receipts prevent duplicate effects | [Bus, outbox and dispatcher](../runtime.md#commons-bus-outbox-dispatcher) |
| <a name="sqlite-and-the-pilot-slice-j06"></a>Who owns the transaction for a hold | [SQLite and the pilot slice](../runtime.md#sqlite-and-the-pilot-slice-j06) |
| <a name="concurrency-two-different-tests"></a>How the tests reproduce a duplicate hold and SQLite writer contention | [Concurrency tests](../runtime.md#concurrency-two-different-tests) |
| <a name="test-layers"></a>Which tests use a real database | [Test layers](../runtime.md#test-layers) |

The [V-7 evidence](v7-baseline.md) records how the configurable gates were checked against the originals.
