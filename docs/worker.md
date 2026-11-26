---
title: The AI worker
status: reviewed 2026-11-26
---

# The AI worker

## Boundary

As built and verified on 2026-11-26:

- **DeepSeek** (`deepseek-flash`) runs as an OpenCode 2.2.6 agent in its own Linux VM: no shared folders, no
  internet, no credentials, no push rights. Its only way out is a capped, metered gateway on the host, which
  holds the key. The VM holds only the gateway's worker token, never the API key.
- **Two accounts.** OpenCode runs as `worker`; its only shell is a fixed `repo-tool` (git inspection and three
  checks). **Repository code runs as a second account, `checker`**: each check goes through a root-owned socket
  to a fresh systemd unit that cannot read either credential or the worker's home, cannot reach the OpenCode
  API, the gateway or SSH, cannot write the checkout, and is killed with all its children when it ends.
- **Config cannot be changed from inside.** Project and user OpenCode config are disabled, formatters are off,
  and edits to config and instruction files are denied.
- Each job is bounded: a `plan` step (5 model steps) reviewed by Claude, then a `build` step (15 steps), then the
  patch is exported and reviewed again. **Generated code runs only in the VM and in CI**, never on the host.
- **Protected paths:** a patch touching `docs/architecture/**`, `tools/verify/**` or a ported test's expected
  values needs the owner's approval (ADR 0005).

**Verified:** the VM's own verifier passes 44 of 44 checks. A hostile probe run as repository code was refused
everything: both credential files and the worker's home (`EACCES`), the checkout and `.git` (`EROFS`), the
OpenCode API, the gateway and SSH (`ECONNREFUSED`), the internet (`EHOSTUNREACH`), and its detached child was
killed at the end of the check. An independent review (Codex) found six weaknesses in the first build of this
boundary; all six were fixed before the first job. A second review of the fixes found no high-severity
issue and four medium ones, all fixed the same evening: a check now passes only on a framed final result
that repository code cannot forge (a probe that printed a fake result and killed the runner was reported as
failed), check output is streamed and capped, scratch space is a 256 MB tmpfs, and the verifier and the
client start in places the worker cannot write. A third review (Fable) of those fixes found them sound, had
`/dev/shm` and shared memory made private to each check, and judged the boundary fit for bounded jobs on this
repo. Open by decision: the OpenCode client inside the VM still runs as root.

## Data boundary

The worker sees only this repo: a port of public MIT code plus our design. No customer data,
secrets, credentials or private infrastructure, ever. DeepSeek's hosted API stores data in China
and trains on it by default, which is acceptable for this content only. Anything with personal or
customer data would go to a provider with an EU data processing agreement and no training, or to a
self-hosted model.

## What each job records

Commit trailers on every accepted change:

```text
Implemented-By: deepseek-flash (OpenCode 2.2.6, job J03)
Reviewed-By: claude-opus-5-5
Worker-Requests: 14
Worker-Cost-USD: 0.031
Review-Minutes: 12
Gate-Catches: G1×2
```

## Jobs

| Job | Scope | Phase |
|---|---|---|
| J01 | Re-derive the Java import graph and event flow as Mermaid, without seeing ours | P1 |
| J02 | Contract-block parser (grammar v1) and its fixtures | P2 |
| J03 | G1 and G2 with fixtures | P2 |
| J04 | G3, G4 with fixtures; the per-component SQL capability | P2 |
| J05 | Commons: bus, outbox, dispatcher, receipts | P2 |
| J06 | Pilot slice: catalogue add-instance, patron place-on-hold, book state and duplicate detection, compensation | P2 |
| J07 | G5 recorder and the three pilot flow tests; crash and concurrency tests | P2 |
| J08–J13 | P3 to P6 | later |
