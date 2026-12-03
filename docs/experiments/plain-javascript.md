# Can the verifier read a JavaScript project?

**Today the repository command verifies TypeScript and C#.** The first candidate worth sizing is a Node project using static ECMAScript modules (`.js` with `"type": "module"`, or `.mjs`). A CLI with two modules, one allowed edge and one forbidden edge is enough to test whether G1 travels. CommonJS, bundler aliases, JSX and mixed module resolution each need their own evidence.

In the worker VM, the current import reader saw two ordinary ESM files (`a.js` importing `b.js`). It classified both as other files and returned zero sources and zero edges. When asked to resolve `./b.js` directly, it refused with `relative import must name a .ts file`. A green result on an empty graph would give the adopter no evidence.

| Part | Current behavior | Work for the first pilot |
|---|---|---|
| File discovery and resolution | The import graph gathers `.ts` files and requires relative imports to end in `.ts`. [Reader](../../tools/verify/imports.ts) | Configure explicit ESM extensions and resolve them. A candidate with zero readable sources must fail. |
| Parsing | The reviewed TypeScript front end explicitly selects `ScriptKind.TS`. [Parser](../../tools/verify/source.ts) | Select JavaScript syntax for JavaScript files. Exercise real ESM syntax, wrong syntax and unsupported imports. Review the parser allowlist before extending it. |
| Repository conventions | The configured structure reader takes module faces, layers and diagrams from reviewed repository data. The production runner also expects .NET build, event, SQL and parity settings. [Configuration](../../tools/verify/engine/config.ts) · [Reader](../../tools/verify/engine/node-structure.ts) | Run only the design check the consumer needs. Keep its file layout, imports and ownership in its own fixture. |
| Evidence | The renamed newsroom fixture exercises the engine inside this repository. [Baseline](../verification/v7-baseline.md) | Record the second repository and exact revision, passing graph and a deliberate forbidden import with its diagnostic. |

Supporting static ESM in the repository command would require changes to source discovery, parser selection and resolution, plus a fixture that proves the check can fail. The other gates have separate event, data, build and test requirements.

## What a second repository used

A private TypeScript application exercised one dependency diagram in its own CI. It pinned this repository at `c4c6261e87b05cac78521b2a11f2233cab3f75fb` and reused the Mermaid contract reader and edge comparison. Its own adapter used its installed TypeScript compiler to resolve imports. The two designed edges matched the source. A fixture introduced a third edge and the same comparison reported it as undesigned.

The consumer owns module discovery, aliases and source locations. The shared code reads the arrows in the diagram and reports differences between the two sets of edges. The plain JavaScript experiment above still requires a source reader for JavaScript.
