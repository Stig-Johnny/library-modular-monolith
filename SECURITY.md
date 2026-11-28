# Security

Please report a vulnerability privately, through GitHub's **Report a vulnerability** button on this
repository's Security tab, not in a public issue. Reports are answered within a week.

This is a demonstration repository: it runs nothing in production and holds no data or secrets. The
parts worth a report are the gates in `tools/verify/` (a way to pass one that should fail) and the
runtime SQL capability in `apps/node/src/commons/owner-sql.ts` (a statement that reaches another owner's table).
Its security reviews are in [docs/reviews/J06.md](docs/reviews/J06.md) and [docs/security](docs/security/).
