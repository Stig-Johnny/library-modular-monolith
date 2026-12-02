import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { configuredDotnetExtractor } from './dotnet-extract.ts'
import { configuredDotnetTests } from './dotnet-tests.ts'
import { validateLibraryConfig } from './engine/config.ts'
import { readConfigFile } from './engine/config-data.ts'

function newsroom() {
  return validateLibraryConfig(readConfigFile(import.meta.dirname, 'migration/newsroom-policy.json'))
}

test('renamed C# test roots, pinned entry and support grants identify the exact test file', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'newsroom-cs-tests-'))
  try {
    const config = newsroom()
    config.dotnet.tests.readers.push('File.Exists')
    const library = validateLibraryConfig(config)
    const { outsideNamespaces } = configuredDotnetExtractor(library, { factorySuffix: 'Store.cs' })
    const reader = configuredDotnetTests(library, { pins: [
      { path: 'specs/News.Specs/Runner.cs', sha256: '0'.repeat(64) },
      { path: 'ports/News.Specs/Reporter.cs', sha256: '0'.repeat(64) },
    ] }, outsideNamespaces)
    const write = (file: string, text: string) => {
      const target = path.join(root, file)
      mkdirSync(path.dirname(target), { recursive: true })
      writeFileSync(target, text)
    }
    const support = 'Directory.CreateTempSubdirectory("journal").FullName; Directory.Delete("journal");'
    write('News.Specs/Runner.cs', 'File.WriteAllText("x", "value");')
    write('News.Specs/Setup/Desk.cs', support)
    write('News.Specs/Reporter.cs', 'File.Exists("x");')
    assert.deepEqual(reader(root), [])

    write('News.Specs/Reporter.cs', support)
    const illegal = reader(root)
    assert.equal(illegal.length, 2)
    assert.ok(illegal.every(row => row.file === 'News.Specs/Reporter.cs' && row.rule === 'CS-test-reads-only'))
    assert.ok(illegal[0]?.message.includes('Setup/Desk.cs'))
    write('News.Specs/Reporter.cs', 'File.ReadAllText("x");')
    assert.equal(reader(root)[0]?.file, 'News.Specs/Reporter.cs')
    write('News.Specs/Setup/Desk.cs', 'Directory.CreateTempSubdirectory("journal");')
    assert.ok(reader(root).some(row => row.file === 'News.Specs/Setup/Desk.cs'))
    write('News.Specs/Reporter.cs', 'using Microsoft.Data.Sqlite;')
    assert.ok(reader(root).some(row => row.message.includes('no Microsoft namespaces')))
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('repository data can narrow file permissions within the reviewed C# test operations', () => {
  const config = newsroom()
  const tests = config.dotnet.tests
  for (const change of [
    { readers: ['File.WriteAllText'] }, { readers: ['Path.GetTempFileName'] },
    { supportCreate: 'File.Create' }, { supportDelete: 'File.WriteAllText' },
    { requiredResultMember: 'CreateSubdirectory' }, { namespaces: ['Microsoft'] },
  ]) {
    assert.throws(() => validateLibraryConfig({ ...config, dotnet: { ...config.dotnet, tests: { ...tests, ...change } } }),
      /unknown reference/)
  }
})
