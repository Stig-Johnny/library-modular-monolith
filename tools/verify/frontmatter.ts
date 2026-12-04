// Issue #195: every Markdown page under docs/ carries the agreed front matter keys, so a reader (or a tool) can
// tell what a page is and how current it is without opening it. Report-only first: CI lists the pages and
// passes; after the first month the CI step runs with --fail. Plain Node, no package (ADR 0002).
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

/** Its id in tools/verify/rules.ts (D52). */
const RULE = 'DOCS-frontmatter'
// Issue #195 follows the existing pages: all 43 with front matter use title and 41 use status.
const REQUIRED_KEYS = ['title', 'status']

function markdownPages(repo: string, dir: string): string[] {
  const pages: string[] = []
  for (const entry of readdirSync(path.join(repo, dir), { withFileTypes: true })) {
    const relative = `${dir}/${entry.name}`
    if (entry.isDirectory()) pages.push(...markdownPages(repo, relative))
    else if (entry.isFile() && entry.name.endsWith('.md')) pages.push(relative)
  }
  return pages
}

function frontmatterProblem(text: string): string | undefined {
  const lines = text.split(/\r?\n/)
  const end = lines.indexOf('---', 1)
  if (lines[0] !== '---' || end === -1) return 'no front matter'

  // The docs use top-level key/value lines. A comment or an empty quoted string supplies no value.
  const present = new Set<string>()
  for (const line of lines.slice(1, end)) {
    const [, key, value] = /^([a-z][a-z0-9-]*):(?:[ \t]+(.*))?$/.exec(line) ?? []
    const trimmed = value?.trim()
    if (key && trimmed && !/^(?:#|(?:""|'')(?:[ \t]+#|$))/.test(trimmed)) present.add(key)
  }
  const missing = REQUIRED_KEYS.filter(key => !present.has(key))
  return missing.length ? `missing key(s): ${missing.join(', ')}` : undefined
}

/** Every page under `repo`/docs without the agreed keys, as `docs/<path>: <problem>`; empty when all carry them. */
export function checkFrontmatter(repo: string): string[] {
  // lstat also keeps a symlink at the root of the docs tree out of the scan.
  try {
    if (!lstatSync(path.join(repo, 'docs')).isDirectory()) return []
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return []
    throw error
  }

  const problems: string[] = []
  for (const page of markdownPages(repo, 'docs').sort()) {
    const problem = frontmatterProblem(readFileSync(path.join(repo, page), 'utf8'))
    if (problem) problems.push(`${page}: ${problem}`)
  }
  return problems
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const fail = args.length === 1 && args[0] === '--fail'
  if (args.length > 0 && !fail) {
    // The verifier's declared Node types (types/node.d.ts) give console only log; exit 2 tells misuse from findings.
    console.log('Usage: node tools/verify/frontmatter.ts [--fail]')
    process.exitCode = 2
  } else {
    const problems = checkFrontmatter(path.resolve(import.meta.dirname, '../..'))
    for (const problem of problems) console.log(`FRONTMATTER [${RULE}] ${problem}`)
    console.log(`FRONTMATTER: ${problems.length} page(s) without the agreed keys${fail ? '' : ' (report-only)'}`)
    process.exitCode = fail && problems.length > 0 ? 1 : 0
  }
}
