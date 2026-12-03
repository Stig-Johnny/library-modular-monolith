import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { checkRepositoryContainers } from './engine/containers.ts'
import { loadRepositoryConfig } from './repository-config.ts'

test('C4 checks the displayed boxes, Git inventory and entry files', () => {
  const repo = path.resolve(import.meta.dirname, '../..')
  const config = loadRepositoryConfig(repo).library
  const root = mkdtempSync(path.join(tmpdir(), 'container-views-'))
  const document = config.roots.contracts + '/README.md'
  const chart = readFileSync(path.join(repo, document), 'utf8')
  const node = 'apps/node/src/main.ts'
  const managed = 'apps/dotnet/src/Library/Main.cs'
  function write(file: string, value: string) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), value)
  }
  function git(...args: string[]) {
    const run = spawnSync('/usr/bin/git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
      '-c', 'core.hooksPath=/dev/null', ...args], { cwd: root, encoding: 'utf8',
      env: { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', PATH: '/usr/bin:/bin' } })
    assert.equal(run.status, 0, run.stderr)
  }
  const findings = () => checkRepositoryContainers(root, config)
  try {
    write(document, chart)
    for (const entry of [node, managed, 'apps/node/src/other.ts']) write(entry, '')
    git('init', '--quiet')
    git('add', '.')
    git('commit', '--quiet', '-m', 'fixture')
    write('apps/probe/src/main.ts', '')
    mkdirSync(path.join(root, 'apps/empty'))
    assert.deepEqual(findings(), [])

    write(document, chart.replace(node, 'apps/node/src/other.ts'))
    assert.match(findings().join('\n'), /entry for node must be apps\/node\/src\/main.ts/)
    write(document, readFileSync(path.join(import.meta.dirname, 'fixtures/containers/drift.md'), 'utf8'))
    rmSync(path.join(root, managed))
    assert.deepEqual(findings(), [
      'G1-container ' + document + ':4: entry-point file is missing or is not a regular file: ' + managed,
      'G1-container ' + document + ':5: diagram shows ghost but no app ships in apps/ghost/',
      'G1-container ' + document + ':1: shipped app missing from diagram: apps/node',
    ])

    write(managed, '')
    write('apps/third/README.md', 'third app')
    git('add', 'apps/third')
    git('commit', '--quiet', '-m', 'ship a third app')
    write(document, chart.replace('  %% contract: containers', '  %% contract: containers\n  third["Third<br/>apps/third/README.md"]'))
    assert.match(findings().join('\n'), /configure an entry point for shipped app apps\/third/)
    config.roots.nodeSource = 'moved/source'
    assert.match(findings().join('\n'), /configured entry is outside the shipped apps: moved\/source\/main.ts/)
  } finally { rmSync(root, { force: true, recursive: true }) }
})
