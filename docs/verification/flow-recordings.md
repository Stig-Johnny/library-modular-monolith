# Reading a flow recording

Each pilot flow test starts a recording through the application and checks the final state after the outbox drains. The application writes one JSON object per message to `<logs>/<app>/<flow>.jsonl`. In the worker VM, the runner clears the log directory at the start of the check and keeps it through the test and comparison stages.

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

## How the evidence is produced

The Node and C# tests select the scenario. The application records commands at its entry points and event deliveries in its dispatcher. A dispatcher records a delivery immediately before invoking the handler. A retry produces another record. An existing receipt skips the handler and the recording. Only the composition root writes the log file. The test gates restrict filesystem access from test code.

To inspect the expected sequence, open the [flow diagrams](../architecture/flows/). For examples of a reordered delivery, a missing event or a malformed line, see the [flow comparison tests](../../tools/verify/flows.test.ts).
