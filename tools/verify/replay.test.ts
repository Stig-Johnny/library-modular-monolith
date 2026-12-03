import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { compareFlow, loadFlows, readFlowLog } from './flows.ts'

test('the replay draws the shared duplicate-hold diagram and follows both verified recordings', () => {
  const repo = path.resolve(import.meta.dirname, '../..')
  const html = readFileSync(path.join(repo, 'demo/duplicate-hold.html'), 'utf8')
  const embedded = /<script type="application\/json" id="replay-data">([^<]+)<\/script>/.exec(html)
  assert.ok(embedded?.[1], 'missing replay data')
  const data = JSON.parse(embedded[1])
  const flow = loadFlows(path.join(repo, 'docs/architecture')).find(f => f.contract.flow === 'duplicate-hold')
  assert.ok(flow)
  const { contract } = flow
  assert.deepEqual(data.lanes, [...contract.actors, ...contract.participants])
  assert.deepEqual(data.steps.map((s: { sender: string; receiver: string; kind: string; name: string }) =>
    [s.sender, s.receiver, s.kind, s.name]), contract.messages.map(m =>
    [m.from, m.to, m.kind === 'command' ? 'call' : 'event', m.text]))
  assert.deepEqual(Object.keys(data.recordings).sort(), ['dotnet', 'node'])
  for (const [port, mode] of [['node', 'full'], ['dotnet', 'from-use-case']] as const) {
    const log = data.recordings[port].map((row: unknown) => JSON.stringify(row)).join('\n') + '\n'
    assert.deepEqual(compareFlow(contract, readFlowLog(log, 'duplicate-hold.jsonl'), mode), [], port)
  }
})
