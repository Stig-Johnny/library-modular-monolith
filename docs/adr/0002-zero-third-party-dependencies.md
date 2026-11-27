---
title: "ADR 0002: No third-party runtime packages; one reviewed dev tool"
status: accepted (Claude as owner, 2026-11-26; owner may overrule)
date: 2026-11-26
---

# ADR 0002: No third-party runtime packages; one reviewed dev tool

## Context

Our rule: no third-party code without a security review first. A typical Node stack (test runner,
ORM, web framework, architecture linter, clone detector) brings hundreds of transitive packages.

## Decision

At runtime, use only what ships with Node 24 LTS:

| Need | Built-in |
|---|---|
| TypeScript | Native type stripping (erasable syntax only: no `enum`, no `namespace`, no parameter properties) |
| Tests and coverage | `node:test`, `node:assert`, `--experimental-test-coverage` |
| Database | `node:sqlite` |
| HTTP | `node:http` |
| Architecture gates, clone detection, Mermaid parsing | Our own code in `tools/verify/` |

One dev dependency: **`typescript`**, one exact version, pinned with its integrity hash, after a
security review. It runs `tsc --noEmit --strict` and provides the parser the import-graph gate uses,
so the gate does not rely on regular expressions.

## Consequences

- `package.json` has **no** `dependencies` and exactly one `devDependency`.
- This follows our security policy. It is not a claim that fewer packages is better engineering: in
  a team we would review and adopt dependency-cruiser (imports) and jscpd (clones) instead of
  writing our own.
- A second candidate, the PostgreSQL driver `pg`, follows the same path: security review, then the
  owner's approval (P7).
- We write the gates ourselves. They stay small and readable, and each has a broken fixture.

## Amendment, 2026-11-27: a linter (D20)

The owner approved a second dev dependency, **`@biomejs/biome` 2.6.9** (linter and formatter),
after security reviews of it and of ESLint with typescript-eslint
([Biome](../security/biome-review.md), [ESLint](../security/eslint-review.md)). It is adopted on
or after **2026-12-01**, when the release is a week old and its advisories have been checked
again, under the review's conditions: exact pin and integrity, `npm ci --ignore-scripts`, the
platform binary run by path (never `npx`), only `biome lint`, `biome format` or `biome ci` with
`--config-path`, no plugins and no package `extends`, a protected `biome.json`, the worker VM and
CI only. Until then the strict `tsc` flags and gates G6 and G8 hold the standards.

