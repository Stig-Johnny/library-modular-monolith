import assert from 'node:assert/strict'
import test from 'node:test'

import { readConfigFile } from './engine/config-data.ts'
import { validateLibraryConfig } from './engine/config.ts'

test('only complete transaction controls can be configured as Node factory exemptions', () => {
  const config = validateLibraryConfig(readConfigFile(import.meta.dirname, 'config/library.json'))
  function grants(factoryTransactions: string[]) {
    return validateLibraryConfig({ ...config, node: { ...config.node, factoryTransactions } }).node.factoryTransactions
  }
  const boundaries = ['BEGIN', 'BEGIN DEFERRED', 'BEGIN IMMEDIATE', 'BEGIN EXCLUSIVE', 'COMMIT', 'ROLLBACK']
  assert.deepEqual(grants(boundaries), boundaries)
  assert.deepEqual(grants([]), [])
  for (const statement of ['SELECT TRUE', 'BEGIN EXCLUSIVE TRANSACTION SELECT TRUE', 'COMMIT; SELECT TRUE']) {
    assert.throws(() => grants([statement]), /factoryTransactions\[0\]: invalid spelling/)
  }
})
