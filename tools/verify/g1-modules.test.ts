import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { checkModules, type Violation } from './g1-modules.ts'
import { locate, relativeName, type Location } from './layout.ts'

const contractsDir = path.resolve(import.meta.dirname, '../../docs/architecture')
const fixturesDir = path.join(import.meta.dirname, 'fixtures')
const goodSrc = path.join(fixturesDir, 'good/src')

test('A: locate follows the source layout table', () => {
  const rows: Array<[string, Location]> = [
    ['main.ts', { module: 'main', component: null, layer: null, role: 'main' }],
    [
      'commons/bus.ts',
      { module: 'commons', component: null, layer: null, role: 'commons' },
    ],
    [
      'commons/index.ts',
      { module: 'commons', component: null, layer: null, role: 'face' },
    ],
    [
      'catalogue/index.ts',
      {
        module: 'catalogue',
        component: 'catalogue',
        layer: null,
        role: 'face',
      },
    ],
    [
      'catalogue/domain/book.ts',
      {
        module: 'catalogue',
        component: 'catalogue',
        layer: 'domain',
        role: 'layer',
      },
    ],
    [
      'catalogue/database.ts',
      {
        module: 'catalogue',
        component: null,
        layer: null,
        role: 'factory',
      },
    ],
    [
      'catalogue/module.ts',
      {
        module: 'catalogue',
        component: null,
        layer: null,
        role: 'manifest',
      },
    ],
    [
      'lending/index.ts',
      { module: 'lending', component: 'root', layer: null, role: 'root' },
    ],
    [
      'lending/database.ts',
      {
        module: 'lending',
        component: null,
        layer: null,
        role: 'factory',
      },
    ],
    [
      'lending/module.ts',
      {
        module: 'lending',
        component: null,
        layer: null,
        role: 'manifest',
      },
    ],
    [
      'lending/patron/index.ts',
      {
        module: 'lending',
        component: 'patron',
        layer: null,
        role: 'face',
      },
    ],
    [
      'lending/book/infrastructure/find-available-book.ts',
      {
        module: 'lending',
        component: 'book',
        layer: 'infrastructure',
        role: 'layer',
      },
    ],
  ]

  for (const [relative, expected] of rows) {
    assert.deepEqual(locate(path.join(goodSrc, relative), goodSrc), expected, relative)
  }

  for (const relative of [
    'catalogue/foo.ts',
    'lending/unknown/x.ts',
    'catalogue/ui/x.ts',
  ]) {
    assert.equal(locate(path.join(goodSrc, relative), goodSrc), null, relative)
  }
})

test('A: relativeName always uses forward slashes', () => {
  assert.equal(relativeName(path.join(goodSrc, 'lending/book/index.ts'), goodSrc), 'lending/book/index.ts')
})

test('B: the good project has no G1 violations', () => {
  assert.deepEqual(checkModules(goodSrc, contractsDir), [])
})

test('C: each broken fixture reports exactly one violation', () => {
  const cases: Array<{ name: string; expected: Violation }> = [
    {
      name: 'catalogue-imports-lending',
      expected: {
        gate: 'G1',
        file: 'catalogue/index.ts',
        line: 1,
        rule: 'G1-module-edge',
        message: 'import not in modules: catalogue -> lending',
      },
    },
    {
      name: 'past-index',
      expected: {
        gate: 'G1',
        file: 'lending/patron/domain/patron.ts',
        line: 1,
        rule: 'G1-past-face',
        message: 'import past index.ts: catalogue/domain/book.ts',
      },
    },
    {
      name: 'patron-imports-book',
      expected: {
        gate: 'G1',
        file: 'lending/patron/application/a.ts',
        line: 1,
        rule: 'G1-component-edge',
        message: 'import not in lending-components: patron -> book',
      },
    },
    {
      name: 'foreign-database',
      expected: {
        gate: 'G1',
        file: 'lending/book/infrastructure/b.ts',
        line: 1,
        rule: 'G1-database-import',
        message: 'database.ts of another module: catalogue/database.ts',
      },
    },
    {
      name: 'cycle',
      expected: {
        gate: 'G1',
        file: 'catalogue/domain/a.ts',
        line: 1,
        rule: 'G1-cycle',
        message: 'value-import cycle: catalogue/domain/a.ts, catalogue/domain/b.ts',
      },
    },
    {
      name: 'outside-layout',
      expected: {
        gate: 'G1',
        file: 'util.ts',
        line: 1,
        rule: 'G1-source-layout',
        message: 'file outside the source layout',
      },
    },
    {
      name: 'package-import',
      expected: {
        gate: 'G1',
        file: 'catalogue/domain/a.ts',
        line: 1,
        rule: 'G1-scan',
        message: 'package import not allowed: lodash',
      },
    },
    // Review additions: type-only imports count for G1; commons imports nothing.
    {
      name: 'type-only-import',
      expected: {
        gate: 'G1',
        file: 'catalogue/index.ts',
        line: 1,
        rule: 'G1-module-edge',
        message: 'import not in modules: catalogue -> lending',
      },
    },
    {
      name: 'commons-imports-catalogue',
      expected: {
        gate: 'G1',
        file: 'commons/index.ts',
        line: 1,
        rule: 'G1-module-edge',
        message: 'import not in modules: commons -> catalogue',
      },
    },
    {
      name: 'template-import',
      expected: {
        gate: 'G1',
        file: 'catalogue/domain/a.ts',
        line: 1,
        rule: 'G1-module-edge',
        message: 'import not in modules: catalogue -> lending',
      },
    },
    {
      name: 'builtin-module',
      expected: {
        gate: 'G1',
        file: 'catalogue/domain/a.ts',
        line: 1,
        rule: 'G1-loading',
        message: 'dynamic loading not allowed: process',
      },
    },
    {
      name: 'eval-call',
      expected: {
        gate: 'G1',
        file: 'catalogue/domain/a.ts',
        line: 1,
        rule: 'G1-loading',
        message: 'dynamic loading not allowed: eval',
      },
    },
    {
      name: 'regex-literal',
      expected: {
        gate: 'G1',
        file: 'catalogue/domain/a.ts',
        line: 1,
        rule: 'G1-loading',
        message: 'regex literal not allowed (use new RegExp)',
      },
    },
    {
      name: 'percent-specifier',
      expected: {
        gate: 'G1',
        file: 'catalogue/domain/a.ts',
        line: 1,
        rule: 'G1-scan',
        message: 'specifier may only use A-Z a-z 0-9 . _ / -: "./%2e%2e/b.ts"',
      },
    },
    {
      name: 'wrong-case',
      expected: {
        gate: 'G1',
        file: 'catalogue/domain/a.ts',
        line: 1,
        rule: 'G1-scan',
        message: 'unresolved import ./book.ts',
      },
    },
    {
      name: 'non-ts-file',
      expected: {
        gate: 'G1',
        file: 'catalogue/domain/a.js',
        line: 1,
        rule: 'G1-source-layout',
        message: 'file outside the source layout',
      },
    },
    {
      name: 'component-past-index',
      expected: {
        gate: 'G1',
        file: 'lending/book/infrastructure/a.ts',
        line: 1,
        rule: 'G1-past-face',
        message: 'import past index.ts: lending/patron/domain/patron.ts',
      },
    },
    {
      name: 'main-past-index',
      expected: {
        gate: 'G1',
        file: 'main.ts',
        line: 1,
        rule: 'G1-past-face',
        message: 'import past index.ts: catalogue/domain/book.ts',
      },
    },
    {
      name: 'component-imports-root',
      expected: {
        gate: 'G1',
        file: 'lending/patron/application/a.ts',
        line: 1,
        rule: 'G1-component-edge',
        message: 'import not in lending-components: patron -> root',
      },
    },
    {
      name: 'root-imports-catalogue',
      expected: {
        gate: 'G1',
        file: 'lending/index.ts',
        line: 1,
        rule: 'G1-component-edge',
        message: 'import not in lending-components: root -> catalogue',
      },
    },
    // Review additions: a query in a specifier; a component face wiring the module's database.
    {
      name: 'query-specifier',
      expected: {
        gate: 'G1',
        file: 'lending/patron/domain/a.ts',
        line: 1,
        rule: 'G1-scan',
        message:
          'specifier may only use A-Z a-z 0-9 . _ / -: "../../../catalogue/domain/book.ts?/../../../lending/patron/domain/ok.ts"',
      },
    },
    {
      name: 'component-face-imports-database',
      expected: {
        gate: 'G1',
        file: 'lending/patron/index.ts',
        line: 1,
        rule: 'G1-database-import',
        message:
          'database.ts may be imported only by its module face (or as a type by infrastructure): lending/database.ts',
      },
    },
    // Second review additions: a face re-exporting its database; main.ts may use process only.
    {
      name: 'face-reexports-database',
      expected: {
        gate: 'G1',
        file: 'catalogue/index.ts',
        line: 1,
        rule: 'G1-database-import',
        message: 'database.ts may not be re-exported: catalogue/database.ts',
      },
    },
    {
      name: 'main-uses-createrequire',
      expected: {
        gate: 'G1',
        file: 'main.ts',
        line: 1,
        rule: 'G1-loading',
        message: 'dynamic loading not allowed: process',
      },
    },
    // Final review addition: bracket access on process in main.ts.
    {
      name: 'main-bracket-process',
      expected: {
        gate: 'G1',
        file: 'main.ts',
        line: 1,
        rule: 'G1-loading',
        message: 'dynamic loading not allowed: process',
      },
    },
    {
      name: 'domain-imports-database',
      expected: {
        gate: 'G1',
        file: 'lending/patron/domain/a.ts',
        line: 1,
        rule: 'G1-database-import',
        message:
          'database.ts may be imported only by its module face (or as a type by infrastructure): lending/database.ts',
      },
    },
    {
      name: 'commons-past-index',
      expected: {
        gate: 'G1',
        file: 'catalogue/domain/a.ts',
        line: 1,
        rule: 'G1-past-face',
        message: 'import past index.ts: commons/bus.ts',
      },
    },
    {
      name: 'dynamic-import-edge',
      expected: {
        gate: 'G1',
        file: 'catalogue/index.ts',
        line: 1,
        rule: 'G1-module-edge',
        message: 'import not in modules: catalogue -> lending',
      },
    },
    // V-6 step 4 (#144): an import or require after a spread. The hand scanner took the spread's last dot for a
    // member access, so it saw no edge and no require; the parser's path sees both.
    {
      name: 'spread-import-edge',
      expected: {
        gate: 'G1',
        file: 'catalogue/index.ts',
        line: 1,
        rule: 'G1-module-edge',
        message: 'import not in modules: catalogue -> lending',
      },
    },
    {
      name: 'spread-require',
      expected: {
        gate: 'G1',
        file: 'catalogue/index.ts',
        line: 1,
        rule: 'G1-scan',
        message: 'require is not allowed',
      },
    },
    {
      name: 'reexport-edge',
      expected: {
        gate: 'G1',
        file: 'catalogue/index.ts',
        line: 1,
        rule: 'G1-module-edge',
        message: 'import not in modules: catalogue -> lending',
      },
    },
    {
      name: 'manifest-imported-by-layer',
      expected: {
        gate: 'G1',
        file: 'lending/book/application/a.ts',
        line: 1,
        rule: 'G1-manifest-import',
        message:
          'module.ts may be imported only by its module face or main.ts: lending/module.ts',
      },
    },
    {
      name: 'manifest-imports',
      expected: {
        gate: 'G1',
        file: 'catalogue/module.ts',
        line: 1,
        rule: 'G1-manifest-import',
        message: 'module.ts may not import anything',
      },
    },
    {
      name: 'face-locally-exports-manifest',
      expected: { gate: 'G1', file: 'catalogue/index.ts', line: 2, rule: 'G1-manifest-import',
        message: 'module.ts may not be re-exported: catalogue/module.ts' },
    },
    {
      name: 'face-default-exports-manifest',
      expected: { gate: 'G1', file: 'catalogue/index.ts', line: 3, rule: 'G1-manifest-import',
        message: 'module.ts may not be re-exported: catalogue/module.ts' },
    },
    // Review addition: a manifest is never re-exported.
    {
      name: 'face-reexports-manifest',
      expected: {
        gate: 'G1',
        file: 'catalogue/index.ts',
        line: 1,
        rule: 'G1-manifest-import',
        message: 'module.ts may not be re-exported: catalogue/module.ts',
      },
    },
  ]

  // Review addition: every fixture directory is in the table, and only those.
  assert.deepEqual(
    readdirSync(path.join(fixturesDir, 'g1')).sort(),
    cases.map((fixture) => fixture.name).sort(),
  )

  for (const fixture of cases) {
    const srcDir = path.join(fixturesDir, 'g1', fixture.name, 'src')
    assert.deepEqual(
      checkModules(srcDir, contractsDir),
      [fixture.expected],
      fixture.name,
    )
  }
})

test('D: a missing src directory returns no violations', () => {
  const srcDir = path.join(fixturesDir, 'g1/does-not-exist/src')
  assert.deepEqual(checkModules(srcDir, contractsDir), [])
})

test('E: a symlink under src is outside the source layout', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'g1-symlink-'))
  try {
    const srcDir = path.join(root, 'src')
    mkdirSync(path.join(srcDir, 'catalogue', 'domain'), { recursive: true })
    writeFileSync(path.join(srcDir, 'catalogue', 'index.ts'), 'export const x = 1\n')
    writeFileSync(
      path.join(srcDir, 'catalogue', 'domain', 'real.ts'),
      'export const x = 1\n',
    )
    symlinkSync(
      path.join(srcDir, 'catalogue', 'domain', 'real.ts'),
      path.join(srcDir, 'catalogue', 'domain', 'link.ts'),
    )
    assert.deepEqual(checkModules(srcDir, contractsDir), [
      {
        gate: 'G1',
        file: 'catalogue/domain/link.ts',
        line: 1,
        rule: 'G1-source-layout',
        message: 'file outside the source layout',
      },
    ])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
