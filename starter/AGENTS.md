# Working on <project>

- Purpose and first user journey: <what the user does, with a link to the contract>.
- Entry points and data owners: <paths and responsibilities>.
- Build and tests: <exact commands, required versions, environment>.
- Review and merge: <who may approve what, exact required check>.
- Restricted resources: <any files, data, credentials or environments that require permission>.

Read the relevant contract before changing behavior. Include its success and rejection tests and a completed PR work record. Record design decisions with their owner.

## Docs checks

Use Node 24 to run `node tools/docs/selftest.ts` and the six checks listed in the
[README](README.md#docs-checks). Keep findings report-only in CI for the first month. Then add
`--fail` to the docs check loop. Overdue reviews continue to go to the weekly issue.
