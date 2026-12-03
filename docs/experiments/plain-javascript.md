# Can the verifier read a JavaScript project?

**Today the repository command verifies TypeScript and C#.** The first candidate worth sizing is a Node project using static ECMAScript modules (`.js` with `"type": "module"`, or `.mjs`). A CLI with two modules, one allowed edge and one forbidden edge is enough to test whether G1 travels. CommonJS, bundler aliases, JSX and mixed module resolution each need their own evidence.

In the worker VM, the current import reader saw two ordinary ESM files (`a.js` importing `b.js`). It classified both as other files and returned zero sources and zero edges. When asked to resolve `./b.js` directly, it refused with `relative import must name a .ts file`. A green result on an empty graph would give the adopter no evidence.

| Part | Current behavior | Work for the first pilot |
|---|---|---|
| File discovery and resolution | The import graph gathers `.ts` files and requires relative imports to end in `.ts`. [Reader](../../tools/verify/imports.ts) | Configure explicit ESM extensions and resolve them. A candidate with zero readable sources must fail. |
| Parsing | The reviewed TypeScript front end explicitly selects `ScriptKind.TS`. [Parser](../../tools/verify/source.ts) | Select JavaScript syntax for JavaScript files. Exercise real ESM syntax, wrong syntax and unsupported imports. Review the parser allowlist before extending it. |
| Repository conventions | The configured structure reader takes module faces, layers and diagrams from reviewed repository data. The production runner also expects .NET build, event, SQL and parity settings. [Configuration](../../tools/verify/engine/config.ts) · [Reader](../../tools/verify/engine/node-structure.ts) | Run only the design check the consumer needs. Keep its file layout, imports and ownership in its own fixture. |
| Evidence | The renamed newsroom fixture exercises the engine inside this repository. [Baseline](../verification/v7-baseline.md) | Record the second repository and exact revision, passing graph and a deliberate forbidden import with its diagnostic. |

**Size:** a bounded change for static ESM G1, involving source discovery, parser selection, resolution and a small invocation path. Full parity with this library’s verifier would also involve its event, data, build and test policies. Select the real consumer and inspect its syntax before estimating those. A pilot in another repository needs that repository’s owner and an approved scope. Issue #181 names no target. Keep the engine in this repository until a real consumer demonstrates what needs to be shared.
