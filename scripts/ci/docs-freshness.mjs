import { json } from 'node:stream/consumers'

const TITLE = 'Docs past their review date'
const CLOSED = 'No pages or diagrams are past their review date. Closing this report.'

export async function syncFreshnessIssue(overdue, { repository, token, request = fetch }) {
  if (!token || !/^[\w.-]+\/[\w.-]+$/.test(repository)) {
    throw new Error('GITHUB_TOKEN and GITHUB_REPOSITORY are required')
  }
  const issues = `https://api.github.com/repos/${repository}/issues`
  async function api(endpoint, method = 'GET', body) {
    const response = await request(issues + endpoint, {
      method,
      redirect: 'error',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw new Error(`GitHub Issues API ${method} failed (${response.status})`)
    if (method === 'GET') return response.json()
  }

  // Paginate and require the bot's authorship because anyone can reuse the title.
  let issue
  for (let page = 1; ; page++) {
    const batch = await api(`?state=open&per_page=100&page=${page}`)
    issue = batch.find(item => item.title === TITLE && item.user?.login === 'github-actions[bot]' && !item.pull_request)
    if (issue || batch.length < 100) break
  }

  if (overdue.length) {
    const body = [
      'These pages and diagrams are past their review date.',
      '',
      ...overdue.map(({ file, line, reviewBy }) => `- \`${line === undefined ? file : `${file}:${line}`}\` (due ${reviewBy})`),
      '',
      'Check each page or diagram against its source and update `checked_on` and `review_by`.',
    ].join('\n')
    if (!issue) await api('', 'POST', { title: TITLE, body })
    else if (issue.body !== body) await api(`/${issue.number}`, 'PATCH', { body })
  } else if (issue) {
    await api(`/${issue.number}/comments`, 'POST', { body: CLOSED })
    await api(`/${issue.number}`, 'PATCH', { state: 'closed', state_reason: 'completed' })
  }
}

if (import.meta.main) {
  const { overdue } = await json(process.stdin)
  await syncFreshnessIssue(overdue, {
    repository: process.env.GITHUB_REPOSITORY,
    token: process.env.GITHUB_TOKEN,
  })
}
