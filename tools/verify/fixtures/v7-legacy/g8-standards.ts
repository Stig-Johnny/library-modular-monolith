// G8: the parts of docs/code-standards.md a scanner can check (D19).
// 1. Every `as` in src/ has a one-line reason in a comment on the line above (`as const` and
//    import or export renames are not casts).
// 2. No assertion inside an `if` in a test: an assertion that can be skipped proves nothing
//    (`assert.fail` is the exception: it is how a test narrows a result).
// 3. No unused export in src/: another src/ file imports it (tests do not count), and a name a
//    face (`index.ts`) exports is imported from outside the face's own directory.
// 4. No test imports main.ts's flow log writer, by name or with `*`: the recorder, not the test,
//    writes the evidence (G5, D46).
// 5. A test reaches no file writer, since it could write the flow log itself (reviews R1, N1, N2,
//    P2-A to P2-D, P2-H): node:fs only by name and only existsSync and readFileSync
//    (support/library.ts also mkdtempSync and rmSync, for its log directory); no other built-in or
//    package; relative imports only from src/, test/ and two verify tools, spelled plainly; every
//    file under test/ a regular .ts file; no import G8 cannot read; node:test only as its default
//    `test`, and that only ever called (it also carries run(), which runs any file); no `declare`;
//    no dynamic import(), process, globalThis, require, getBuiltinModule or JSON (the recorder
//    writes each line with JSON.stringify). A detector, not a proof: obfuscated access to another
//    global the recorder uses is for review.
import path from 'node:path'
import { bindStandards } from '../../engine/node-standards.ts'
export type { StandardsViolation } from '../../engine/node-standards.ts'

/** main.ts's non-exported flow log writer; the name is refused in a test even if it is exported later. */
const FLOW_LOG_WRITER = 'openFlowLog'

/** Rule 5: what a test may import that is not a relative file. */
const TEST_BUILTINS = new Set(['node:assert/strict', 'node:fs', 'node:os', 'node:path', 'node:sqlite', 'node:test'])
/** Rule 5: the node:fs names every test may import (reading only), and the extra ones per file. */
const TEST_FS_NAMES = new Set(['existsSync', 'readFileSync'])
/** Rule 5: the verify tools a test may import (their readers and comparer), from the repository root. */
const TEST_TOOLS = ['tools/verify/contracts.ts', 'tools/verify/flows.ts']

const TEST_FS_EXTRA: ReadonlyMap<string, ReadonlySet<string>> = new Map([['support/library.ts', new Set(['mkdtempSync', 'rmSync'])]])

// Keep the original name and permission predicates independently callable for V-7.
export const checkStandards = bindStandards({
  sourceLabel: 'src',
  isEntry: (file, src) => file === path.join(src, 'main.ts'),
  isFace: file => path.basename(file) === 'index.ts',
  reachesWriter(statement, srcDir) {
    if (statement.target !== path.resolve(srcDir, 'main.ts')) return false
    if (statement.kind === 'import') return statement.names === 'all' || statement.names.includes(FLOW_LOG_WRITER)
    return statement.names === 'all' || statement.names.some(pair => pair.local === FLOW_LOG_WRITER)
  },
  writerAdvice: `a test may not import main.ts's flow log writer (\`${FLOW_LOG_WRITER}\`, or main.ts with \`*\`): the recorder, not the test, writes the evidence`,
  permitsBuiltin: specifier => TEST_BUILTINS.has(specifier),
  permitsFs: (file, name) => TEST_FS_NAMES.has(name) || TEST_FS_EXTRA.get(file)?.has(name) === true,
  permitsTool: (target, base) => TEST_TOOLS.some(tool => path.resolve(base, tool) === target),
  relativeAdvice: `a test may import a relative file only from src/, test/ or ${TEST_TOOLS.join(', ')}`,
})
