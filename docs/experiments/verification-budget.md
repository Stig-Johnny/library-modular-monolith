# Verification budget (V-2)

Updated by hand, 2026-11-30, by the lead, from the commits named (line counts of `tools/verify/*.ts`
against `src` and tests; runtime from the VM's `repo-tool check all` at 72625bb). The budget asks
whether the gates stay smaller than what they check, and cheap to run.

| Phase end | Commit | Gate code | Gate tests | App code | App tests | Gate code / app code |
|---|---|---|---|---|---|---|
| P2 (J06, Node only) | 8c7f02f | 3,615 | 2,202 | 3,742 | 4,292 | 0.97 |
| P9 (C# port, gates for both) | 8bebc4b | 5,524 | 3,554 | 8,403 | 10,377 | 0.66 |
| J07 (to J07-4) | 58c3ac3 | 6,268 | 4,192 | 9,119 | 10,890 | 0.69 |
| V-1 to V-6 (the parser) | 21246cb | 6,479 | 4,743 | 9,119 | 10,890 | 0.71 |
| V-7 (retirement) | 0f95c58 | 7,103 | 6,640 | 9,119 | 10,890 | 0.78 |

V-6 did not shrink the gates much: the scanner went from 1,059 lines (`imports.ts`) to 935 (`imports.ts` 266,
`source.ts` 538, `scanned.ts` 131), not the 400 fewer the design estimated, and V-1, V-3, V-5 and the lockfile
check added rules, so gate code grew by 211 lines since J07. Its gain is correctness: a real parser decides what
the code says, which closed a hole the hand lexer had (an import behind a spread, #144) and, before the switch,
one the first tree reader had (a decorated import declaration), and the test stage went from 6.0 s to 9 to 12 s.

Runtime is still not the cost: at J07 the gates' own stage took 0.5 s, the type check 0.8 s and the flow
compare 0.1 s, the Node tests with the gates' tests 6.0 s, and the .NET build 7.2 s; after V-6 (VM check at
f2feaaf) the gates took 1.1 s, the type check 1.7 s and the tests 12.0 s (9.3 s in another run), since every
gate now parses each file. The cost is lines to read and keep: every new rule names what it catches and its finding (V-1's
register).

**V-7 maintenance cost.** The worker counted newline-delimited lines recursively at `0f95c58`. The table counts production and test TypeScript separately. Outside those columns are 180 lines of ambient declarations, 916 lines of configuration and other verifier data, and 1,118 lines in 204 fixture files. Before V-7 those three counts were 153, 119 and 833. At the Step 5 merge, 62 migration files alone added 9,889 lines. Step 6 removes them. In one full VM run at the measured revision, verification took 1.6 s, strict types 1.7 s, Node tests 22.3 s, the .NET build 8.5 s and flow comparison 0.1 s.

The lasting cost is concentrated in verification. The apps gained no lines during V-7. The verifier went from 23 to 59 production files and gained 624 lines. A maintainer tracing a G3 event finding now crosses the public gate, repository binding and configured event reader. Keep the public commands and app-test readers stable. For the next gate change, start with the failure it must catch and reuse the existing reader. A second repository with a concrete requirement would justify revisiting packaging.

The contributor documentation also repeats itself. At Step 5 the verification guide was 630 lines and mixed gate behavior with bus, outbox, SQLite and concurrency design. Nine historical security reviews accounted for 4,593 of the 8,169 Markdown lines in the root guides and `docs/`. Keep those reviews available as evidence. For the next documentation edit, let the verification guide own failure messages and commands, link application behavior to its architecture document, and keep project status in the plan. This step shortened the verifier introduction, retired the migration diary to a permanent link, and removed the repeated work queue from the agent guide.
