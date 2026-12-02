import assert from 'node:assert/strict'
import test from 'node:test'
import { readConfigFile } from './engine/config-data.ts'
import { validateLibraryConfig } from './engine/config.ts'

test('D50 accepts subsets of its three composition-file grants and refuses other host types', () => {
  const config = validateLibraryConfig(readConfigFile(import.meta.dirname, 'config/library.json'))
  function withGrant(mainFileTypes: string[]) {
    return validateLibraryConfig({ ...config, dotnet: { ...config.dotnet, mainFileTypes } }).dotnet.mainFileTypes
  }
  assert.deepEqual(withGrant([]), [])
  assert.deepEqual(withGrant(['Path']), ['Path'])
  for (const type of ['FileStream', 'Console']) {
    assert.throws(() => withGrant([type]), /C# composition file types: unknown reference/)
  }
})

test('a repository may narrow the reviewed System namespaces', () => {
  const config = validateLibraryConfig(readConfigFile(import.meta.dirname, 'config/library.json'))
  function withNamespaces(namespaces: string[]) {
    return validateLibraryConfig({ ...config, dotnet: { ...config.dotnet, namespaces } }).dotnet.namespaces
  }
  assert.deepEqual(withNamespaces(['System.Text']), ['System.Text'])
  assert.throws(() => withNamespaces(['System.IO']), /C# System namespaces: unknown reference/)
})
