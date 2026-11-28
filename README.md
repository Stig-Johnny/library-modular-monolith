# Library: a modular monolith whose diagrams CI will enforce

Node/TypeScript port of [`ddd-by-examples/library`](https://github.com/ddd-by-examples/library)
(Jakub Pilimon, Bartłomiej Słota; MIT). **Status: the pilot slice (add a copy, place a hold, the duplicate hold and its compensation) runs end to end on SQLite; gates G1 to G4, G6 and G8 and the strict type check run in the worker sandbox and in CI, which a merge requires.**

- **Contracts are diagrams.** Module, layer, event, data and flow diagrams will be parsed in CI;
  code that drifts from them will fail the build.
- **Every gate is proven able to fail** against a deliberately broken fixture before it is trusted.
- **AI writes code under the gates.** A sandboxed DeepSeek worker implements bounded jobs and Claude
  reviews them. Claude also takes design decisions as the owner's delegate, each recorded in the
  [decisions log](docs/decisions-log.md); spending, credentials, infrastructure, third-party code and
  every merge stay with the owner.

**10-minute path:** this page → [Architecture](docs/architecture/README.md) →
[Verification](docs/verification/README.md) → [What reading the original found](docs/java-reference/README.md#findings).

## Why this exists

When code gets cheap to write, verification becomes the bottleneck. This project is a small,
complete example of a **paved road** for a modular monolith: bounded contexts found by Event
Storming, contracts kept as diagrams, gates that hold the code to them, and event plumbing
(outbox, idempotent handlers, retries, dead letters, replay) that a product team gets for free.

## All documents

| Document | Answers |
|---|---|
| [Plan](docs/00-plan.md) | Phases, the pilot slice and how it is measured |
| [Engineering approach](docs/engineering-approach.md) | Each principle, and the gate or review that holds the code to it |
| [Event Storming](docs/domain/event-storming.md) | What happens in a library; where the boundary is |
| [Architecture](docs/architecture/README.md) | C4 views and the five contracts |
| [Verification](docs/verification/README.md) | Gates G1–G8, how each can fail, the test layers |
| [Code standards](docs/code-standards.md) | What every change is held to, by the gates and by review |
| [Java reference](docs/java-reference/README.md) | Scenarios to reproduce, and findings in the original |
| [Worker](docs/worker.md) | How the AI worker is bounded, and what each job records |
| [Decisions](docs/adr/) and [log](docs/decisions-log.md) | ADRs 0001–0007, and who decided what |

## Commands

```sh
npm ci --ignore-scripts            # the one dev dependency, typescript 6.0.3
npm test                           # tests (node --test)
npm run verify                     # gates G1-G4, G6 and G8
npm run typecheck                  # tsc --strict
```

There is no app to start yet: `apps/node/src/main.ts` exports `createLibrary`, which the flow tests drive. The
HTTP API comes in P6 ([plan](docs/00-plan.md#phases)).

## Credits

Domain model, rules, Event Storming material and test scenarios come from the original authors
(MIT, see `LICENSE-original`). The port, the gates and these docs are new work, also under MIT
(`LICENSE`).
