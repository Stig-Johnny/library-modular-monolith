import { readdirSync } from 'node:fs'
import path from 'node:path'

export function markdownPages(repo: string, dir: string): string[] {
  const pages: string[] = []
  for (const entry of readdirSync(path.join(repo, dir), { withFileTypes: true })) {
    // Keep finding paths portable and stay within the docs tree by skipping symlinks.
    const relative = `${dir}/${entry.name}`
    if (entry.isDirectory()) pages.push(...markdownPages(repo, relative))
    else if (entry.isFile() && entry.name.endsWith('.md')) pages.push(relative)
  }
  return pages
}

type DocsCheck = {
  file: string
  label: string
  rule: string
  summary: string
  check: (repo: string) => string[]
}

export function runDocsCheck({ file, label, rule, summary, check }: DocsCheck): void {
  const args = process.argv.slice(2)
  const fail = args.length === 1 && args[0] === '--fail'
  if (args.length > 0 && !fail) {
    // Exit 2 distinguishes command misuse from findings.
    console.log(`Usage: node tools/verify/${file} [--fail]`)
    process.exitCode = 2
    return
  }

  const problems = check(path.resolve(import.meta.dirname, '../..'))
  for (const problem of problems) console.log(`${label} [${rule}] ${problem}`)
  console.log(`${label}: ${problems.length} ${summary}${fail ? '' : ' (report-only)'}`)
  process.exitCode = fail && problems.length > 0 ? 1 : 0
}
