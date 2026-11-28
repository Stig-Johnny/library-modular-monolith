import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'

import { ALL_TABLES } from '../../src/commons/index.ts'
import { loadContracts, requireContract } from '../../../../tools/verify/contracts.ts'

const contractsDir = path.resolve(import.meta.dirname, '../../../../docs/architecture')

test("S-10: commons' table list matches the data contract", () => {
  const data = requireContract(loadContracts(contractsDir), 'flowchart', 'data')
  if (data.kind !== 'flowchart') assert.fail('data must be a flowchart')
  const databases = new Set(data.databaseNodes.map((node) => node.id))
  const tables = data.edges
    .filter((edge) => !databases.has(edge.to))
    .map((edge) => edge.to)
    .sort()

  assert.deepEqual([...ALL_TABLES].sort(), tables)
})
