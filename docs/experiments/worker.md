# The AI worker

The worker writes a patch for one bounded job. A lead supplies the brief, reads the patch line by line and checks it against the acceptance tests. The owner decides whether it merges.

## How a patch gets accepted

1. **Agree on the task.** The brief names the files the worker may change and what the finished behavior should look like. The lead reviews the worker’s plan before the build starts.
2. **Build and check in the VM.** The worker edits its checkout and requests checks through `repo-tool`. The usual budget is five model steps for the plan and fifteen for a build round. A job that needs more work can take another recorded round.
3. **Review the result.** The lead inspects the diff, the test assertions and the check results. Changes to architecture contracts, verification tools, protected .NET build files or the expected values of ported tests need owner approval. CI checks the proposed merge. [Worker review policy](../adr/0005-ai-worker-under-review.md)

## Boundary

The worker runs in a Linux VM. It can inspect Git and request tests. It has no push rights, shared host folders or direct internet access. A metered gateway handles model requests and holds the provider API key.

A separate account runs repository code with a read-only checkout, private scratch space and no network access. The runner checks the installed toolchain against reviewed hashes. A green run means the runner observed the expected success signals. Test code can report success even when it misses a defect. The reviewer reads the assertions and checks whether the patch delivers the behavior in the brief. [Sandbox reviews](../reviews/P9P10-sandbox.md) · [Dated isolation and toolchain checks](https://github.com/Stig-Johnny/library-modular-monolith/blob/5880588a12b4e3cfe941e2a8ac301796f9a044e3/docs/worker.md#boundary)

## Data boundary

The worker receives this repository’s public MIT-derived code and project design. Customer data, personal data, credentials and private infrastructure are outside its scope. The project approved this content for a hosted model whose data review assumed requests could be retained and used for training. A different data set needs its own review. [Worker decision](../adr/0005-ai-worker-under-review.md)

## What each job records

The squash commit identifies the model, reviewer, request count, cost, review time and findings. The ledger distinguishes a defect caught by a gate from one a reviewer found by reading the patch. That distinction helps the next person decide whether to improve a test, a rule or the brief.

## Jobs

The pilot was built in stages. For example, J06 added SQLite persistence and the hold use case. J07 added recordings that show whether the running app follows the diagrams. The [job list](worker-records.md#jobs) maps each job to its scope.

## Job ledger

For the cost and outcome of an individual attempt, use the [job ledger](worker-records.md#job-ledger). It includes restarts and fixes. Several rows can belong to one PR.

## Summary per phase

| Phase | Build or fix jobs | Of those, rework | Worker cost (USD) | Cost per job (USD) |
|---|---:|---:|---:|---:|
| P2 · Node pilot | 30 | 16 | 20.16 | 0.67 |
| P9 · C# port | 13 | 7 | 5.61 | 0.43 |
| J07 · HTTP and flow recordings | 2 | 0 | 1.18 | 0.59 |

These are historical gateway costs for worker requests. They exclude the lead’s time. J07’s C# recorder ported a design already reviewed in Node, so its lower rework count cannot establish which model performs better. [Phase totals and counting method](worker-records.md#summary-per-phase)

## First-pass quality

Passing tests and getting the behavior right can be different outcomes. On P9-4, all 195 tests passed, but a fresh reviewer found that the five-hold limit had been applied to researchers. The lead added tests for the missed cases. The fix was checked against those tests.

The [first-pass table](worker-records.md#first-pass-quality) records the findings, patch size and lead-written fixes for each measured job. It also names what changed in the next brief or review.
