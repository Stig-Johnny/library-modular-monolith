import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'

import { validateLibraryConfig } from './engine/config.ts'
import { configuredReader } from './engine/node-reader.ts'
import { loadRepositoryConfig } from './repository-config.ts'

test('configured SQL names retain their source spelling across identifiers and string tokens', () => {
  const { library } = loadRepositoryConfig(path.resolve(import.meta.dirname, '../..'))
  const bindings = { ...library.node.bindings, sqlTag: '__query', execute: '__run', prepare: '__compile', checkedCallback: '__verified' }
  const config = validateLibraryConfig({ ...library, node: { ...library.node, bindings } })
  const reader = configuredReader(config)
  const input = [
    'const direct = __query`SELECT 1`',
    'const member = db.__query`SELECT 2`',
    'db.__run("COMMIT")',
    'const factory = (__verified: string) => db.__compile(__verified)',
    'const wrong = (other: string) => db.__compile(other)',
    'const strings = ["__query", "__compile"]',
    'db.prepare("legacy")',
  ].join('\n')
  const { sqlTemplates, calls, sqlMisuses } = reader.scanSource(input, 'example.ts')
  assert.deepEqual(sqlTemplates, [{ line: 1, text: 'SELECT 1' }, { line: 2, text: 'SELECT 2' }])
  assert.deepEqual(calls, [
    { line: 3, name: '__run', arg: 'COMMIT', checked: false },
    { line: 4, name: '__compile', arg: null, checked: true },
    { line: 5, name: '__compile', arg: null, checked: false },
    { line: 6, name: '__compile', arg: null, checked: false },
  ])
  assert.deepEqual(sqlMisuses, [{ line: 6 }])
})
