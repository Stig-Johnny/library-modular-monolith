import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { validateLibraryConfig } from './engine/config.ts'
import type { Call, Scanned } from './scanned.ts'

test('the shipped Node readers, gates and commands follow a reviewed policy change', async () => {
  const repo = path.resolve(import.meta.dirname, '../..')
  const root = mkdtempSync(path.join(tmpdir(), 'switched-node-'))
  const verifier = path.join(root, 'tools/verify')
  const commit = '0123456789abcdef0123456789abcdef01234567'
  function command(status: number, name: string, ...args: string[]) {
    const child = spawnSync(process.execPath, ['--disallow-code-generation-from-strings', path.join(verifier, name), ...args],
      { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', GIT_COMMIT: commit } })
    if (child.error) throw child.error
    const output = child.stdout + child.stderr
    assert.equal(child.status, status, output)
    return output
  }
  try {
    cpSync(import.meta.dirname, verifier, { recursive: true,
      filter: file => path.basename(file) !== 'fixtures' && !file.endsWith('.test.ts') })
    for (const file of ['node_modules/typescript/lib/typescript.js', 'node_modules/typescript/package.json']) {
      cpSync(path.join(repo, file), path.join(root, file), { recursive: false })
    }
    writeFileSync(path.join(root, 'package.json'), '{"type":"module"}')
    const library = path.join(verifier, 'config/library.json')
    const original = readFileSync(library, 'utf8')
    const policy = validateLibraryConfig(JSON.parse(original))
    policy.roots.nodeSource = 'product/code'
    policy.roots.contracts = 'design/contracts'
    const lending = policy.modules.domains.find(module => module.id === 'lending')
    assert.ok(lending)
    lending.id = 'circulation'
    const allowance = policy.dotnet.rootAllowances.find(item => item.module === 'lending')
    assert.ok(allowance)
    allowance.module = lending.id
    for (const site of policy.publishers.sites) if (site.module === 'lending') site.module = lending.id
    policy.node.bindings.manifest = 'deliveries'
    policy.node.bindings.execute = 'runStatement'
    policy.node.bindings.prepare = 'compileStatement'
    policy.node.bindings.checkedCallback = 'approvedText'
    policy.generator = 'tools/verify/model.ts'
    const revised = JSON.stringify(policy)
    const digest = (text: string) => createHash('sha256').update(text).digest('hex')
    const adapter = path.join(verifier, 'repository-build-target.ts')
    writeFileSync(adapter, readFileSync(adapter, 'utf8').replace(digest(original), digest(revised)))
    writeFileSync(library, revised)

    const contracts = path.join(root, policy.roots.contracts)
    cpSync(path.join(repo, 'docs/architecture'), contracts, { recursive: true })
    const modules = path.join(contracts, 'modules.md')
    writeFileSync(modules, readFileSync(modules, 'utf8')
      .replaceAll(' --> lending', ' --> circulation').replaceAll('lending --> ', 'circulation --> '))
    const partial = command(0, 'all.ts', '--without', 'worker')
    assert.ok(partial.includes('G1, G2, G3, G4: code/ does not exist yet; nothing to check'), partial)
    assert.ok(partial.includes('--without worker: dropped 0 violation(s) of worker rules'), partial)

    const notesFile = 'rule-notes.json'
    const notes: { schemaVersion: number; notes: { id: string; summary: string }[] } =
      JSON.parse(readFileSync(path.join(verifier, 'config', notesFile), 'utf8'))
    const layoutNote = notes.notes.find(note => note.id === 'G1-source-layout')
    assert.ok(layoutNote)
    layoutNote.summary = 'Every source file belongs to a configured directory.'
    const snapshots = path.join(verifier, 'repository-config.ts')
    for (const [name, updated] of [
      ['parity-exceptions.json', JSON.stringify({ schemaVersion: 1, groups: [] })],
      [notesFile, JSON.stringify(notes)],
    ] as const) {
      const file = path.join(verifier, 'config', name)
      const before = readFileSync(file, 'utf8')
      writeFileSync(file, updated)
      const refusal = command(1, 'all.ts')
      assert.ok(refusal.includes('build configuration differs from its reviewed snapshot: ' + name), refusal)
      writeFileSync(snapshots, readFileSync(snapshots, 'utf8').replace(digest(before), digest(updated)))
    }
    const parity: typeof import('./test-parity.ts') = await import(path.join(verifier, 'test-parity.ts'))
    assert.deepEqual(parity.PARITY_EXCEPTIONS, [])
    assert.deepEqual(parity.checkParity(root), { violations: [], skipped: 0 })
    const rules: typeof import('./rules.ts') = await import(path.join(verifier, 'rules.ts'))
    assert.equal(rules.RULES.find(rule => rule.id === layoutNote.id)?.summary, layoutNote.summary)

    const src = path.join(root, policy.roots.nodeSource)
    cpSync(path.join(import.meta.dirname, 'fixtures/good/src'), src, { recursive: true })
    const events: typeof import('./g3-events.ts') = await import(path.join(verifier, 'g3-events.ts'))
    assert.deepEqual(events.MODULES, ['catalogue', 'circulation'])
    assert.deepEqual(events.checkEvents(src, contracts).map(row => [row.file, row.message]), [
      ['catalogue/module.ts', 'deliveries not in the accepted shape'],
      ['lending/module.ts', 'deliveries not in the accepted shape'],
    ])
    for (const domain of policy.modules.domains) {
      const file = path.join(src, domain.nodeDirectory, domain.nodeManifest)
      writeFileSync(file, readFileSync(file, 'utf8').replace('const manifest', 'const deliveries'))
    }
    assert.deepEqual(events.checkEvents(src, contracts), [])
    const markdown = command(0, 'extract.ts')
    assert.ok(markdown.includes('Generated by tools/verify/model.ts (tools/verify generator version 1) from commit ' + commit), markdown)
    assert.ok(markdown.includes('catalogue --> BookInstanceAddedToCatalogue{{BookInstanceAddedToCatalogue}}'), markdown)

    const input = "db.runStatement('COMMIT')\nconst factory = (approvedText: string) => db.compileStatement(approvedText)"
    const file = path.join(src, 'lending/database.ts')
    writeFileSync(file, input)
    const graph: typeof import('./imports.ts') = await import(path.join(verifier, 'imports.ts'))
    const scanner: typeof import('./source.ts') = await import(path.join(verifier, 'source.ts'))
    const calls = [
      { line: 1, name: 'runStatement', arg: 'COMMIT', checked: false },
      { line: 2, name: 'compileStatement', arg: null, checked: true },
    ]
    const treeScan: Scanned = scanner.scanTree(scanner.parse(input, file))
    const sourceScan: Scanned = graph.scanSource(input, file)
    const publicCalls: Call[] = sourceScan.calls
    assert.deepEqual(treeScan.calls, calls)
    assert.deepEqual(publicCalls, calls)
    assert.deepEqual(graph.buildImportGraph(src).calls.filter(row => row.file === file), calls.map(call => ({ file, ...call })))
    const data: typeof import('./g4-data.ts') = await import(path.join(verifier, 'g4-data.ts'))
    assert.deepEqual(data.checkData(src, contracts), [])
    writeFileSync(file, input.replaceAll('approvedText', 'checkedSql'))
    assert.deepEqual(data.checkData(src, contracts), [{ gate: 'G4', rule: 'G4-factory-call', file: 'lending/database.ts',
      line: 2, message: '.compileStatement argument must be a string literal' }])
    writeFileSync(file, "import '../../outside.ts'")
    assert.throws(() => graph.buildImportGraph(src), /import leaves code: \.\.\/\.\.\/outside\.ts/)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
