# Start a repository

Copy the contents of this directory, including `.github`, into the new repository. Adapt the owner, commands and first contract before opening the first pull request.

1. Fill in [AGENTS.md](AGENTS.md). Name the person responsible for accepting a change and the environment where checks run.
2. Describe one user-visible interaction in [contracts](contracts/README.md). Add a success test and a rejection test for it.
3. Put your real checks in `scripts/ci/check.sh`. Make the script exit unsuccessfully when a test fails or its intended test set is empty. The workflow fails until the script exists. The pinned secret scanner is included.
4. Open a PR and confirm the single job named `check` runs the scan, docs checks and your tests. Require that job on the target branch in the repository settings. The workflow file supplies the check. Branch protection selects it.
5. Use the [PR template](.github/pull_request_template.md) for the work record. Write significant design choices in an [ADR](docs/adr/template.md) and record who agreed in the [decision log](docs/decisions.md).

The workflow pins checkout and the scanner to the versions reviewed for this example. The adopting repository's owner selects runtime versions and approves tool changes there. [Scanner review](https://github.com/Stig-Johnny/library-modular-monolith/blob/8ef82995059331fbbe37d3185198dcb71385475c/docs/security/gitleaks-review.md)

## Docs checks

Use Node 24 (the workflow pins 24.22.3). Node strips the types directly, so the checks need no
compiler, package manager or install. Run `node tools/docs/selftest.ts` to see each broken fixture
detected. Run `node tools/docs/<check>.ts` with one of these names to check your own docs.

| Check | What it reads |
|---|---|
| `frontmatter` | Non-empty `title` and `status` in Markdown pages under `docs/`. |
| `links` | Local links and anchors in `docs/` and the root README. |
| `decisions` | Unique IDs and reciprocal supersession markers in ADRs and the decision log. |
| `generated-blocks` | Named generated blocks and source line references in prose. Use a named symbol or heading. |
| `freshness` | Review metadata in `docs/`, the root README and `AGENTS.md`. Pages with any review fields need `owner`, `checked_on` and `review_by` (dates as `YYYY-MM-DD`). |
| `diagrams` | Mermaid fences, diagram types and markers in `docs/` and root Markdown. |

Keep the CI loop report-only for the first month, then add `--fail` to the Node command in the
loop. Overdue reviews stay report-only. The weekly workflow opens or updates an issue for
overdue pages and diagrams, and closes it when the list is clear. It runs on Mondays at 06:00 UTC
or on demand from the default branch. The workflow uses `GITHUB_TOKEN` to manage the issue and
never edits files.

Inside an illustrative Mermaid block, add a comment in the form
`%% illustrative: owner=lead; checked_on=YYYY-MM-DD; review_by=YYYY-MM-DD`. Use `lead` or `owner`
and schedule the review within 90 days. For a diagram checked against code, use a recognized
`%% contract: <id>` marker under `docs/architecture/` and wire the corresponding project gate
into `scripts/ci/check.sh`.

The table in [docs-generators.ts](tools/docs/docs-generators.ts) starts empty. To generate a fact
from an authoritative file, add a named entry to the map, such as
`generators.set('command-summary', repo => renderCommands(repo))`, and define or import the renderer.
The renderer receives the repository root and returns Markdown without a trailing newline. Put
`<!-- generated:command-summary -->` and `<!-- /generated:command-summary -->` on their own lines
around the block. Run `node tools/docs/generated-blocks.ts --write` to update it.
