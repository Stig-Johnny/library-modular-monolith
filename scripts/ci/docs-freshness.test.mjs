import assert from 'node:assert/strict'
import test from 'node:test'

import { syncFreshnessIssue } from './docs-freshness.mjs'

const TITLE = 'Docs past their review date'
const overdue = [
  { file: 'AGENTS.md', reviewBy: '2027-01-01' },
  { file: 'docs/00-plan.md', reviewBy: '2026-12-26' },
  { file: 'docs/architecture/demo.md', line: 7, reviewBy: '2027-03-04' },
]

function mockApi(...lists) {
  const calls = []
  async function request(url, options) {
    const endpoint = url.replace('https://api.github.com/repos/example/library/issues', '')
    assert.equal(options.headers.Authorization, 'Bearer test-token')
    const body = options.body === undefined ? undefined : JSON.parse(options.body)
    if (options.method === 'GET') {
      calls.push([options.method, endpoint])
      assert.ok(lists.length, 'unexpected issue listing')
      return Response.json(lists.shift())
    }
    calls.push([options.method, endpoint, body])
    return new Response(null, { status: 204 })
  }
  const sync = pages => syncFreshnessIssue(pages, { repository: 'example/library', token: 'test-token', request })
  return { calls, sync }
}

const FIRST_PAGE = ['GET', '?state=open&per_page=100&page=1']
const report = (number, body) => ({ number, title: TITLE, body, user: { login: 'github-actions[bot]' } })

test('creates a report with overdue pages and diagrams and ignores other uses of the same title', async () => {
  const { calls, sync } = mockApi([
    { ...report(7), pull_request: {} },
    { ...report(8), user: { login: 'example' } },
  ])
  await sync(overdue)
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[0], FIRST_PAGE)
  const [method, endpoint, issue] = calls[1]
  assert.deepEqual([method, endpoint, issue.title], ['POST', '', TITLE])
  assert.match(issue.body, /AGENTS\.md` \(due 2027-01-01\)/)
  assert.match(issue.body, /docs\/00-plan\.md` \(due 2026-12-26\)/)
  assert.match(issue.body, /docs\/architecture\/demo\.md:7` \(due 2027-03-04\)/)
})

test('edits the existing report across pages and leaves an identical body alone', async () => {
  const otherIssues = Array.from({ length: 100 }, (_, number) => ({ number: number + 1, title: 'Other' }))
  const { calls, sync } = mockApi(otherIssues, [report(101, 'Old report')])
  await sync(overdue)
  assert.deepEqual(calls.slice(0, 2), [FIRST_PAGE, ['GET', '?state=open&per_page=100&page=2']])
  const [method, endpoint, patch] = calls[2]
  assert.equal(calls.length, 3)
  assert.deepEqual([method, endpoint], ['PATCH', '/101'])
  assert.match(patch.body, /AGENTS\.md/)

  const unchanged = mockApi([report(101, patch.body)])
  await unchanged.sync(overdue)
  assert.deepEqual(unchanged.calls, [FIRST_PAGE])
})

test('comments and closes a resolved report, and opens no issue when the list is empty', async () => {
  const { calls, sync } = mockApi([report(12)], [])
  await sync([])
  await sync([])
  assert.deepEqual(calls, [
    FIRST_PAGE,
    ['POST', '/12/comments', { body: 'No pages or diagrams are past their review date. Closing this report.' }],
    ['PATCH', '/12', { state: 'closed', state_reason: 'completed' }],
    FIRST_PAGE,
  ])
})

test('fails on GitHub API errors without including the response or token in the diagnostic', async () => {
  await assert.rejects(syncFreshnessIssue(overdue, {
    repository: 'example/library',
    token: 'test-token',
    request: async () => new Response('private response', { status: 403 }),
  }), { message: 'GitHub Issues API GET failed (403)' })
})
