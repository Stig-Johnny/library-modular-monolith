// Issue #196: CI can check local Markdown destinations without making network requests (ADR 0002).
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

const RULE = 'DOCS-links'

function entryAt(file: string) {
  try {
    return lstatSync(file)
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
      return undefined
    }
    throw error
  }
}

function markdownPages(repo: string, dir: string): string[] {
  const pages: string[] = []
  for (const entry of readdirSync(path.join(repo, dir), { withFileTypes: true })) {
    const relative = `${dir}/${entry.name}`
    if (entry.isDirectory()) pages.push(...markdownPages(repo, relative))
    else if (entry.isFile() && entry.name.endsWith('.md')) pages.push(relative)
  }
  return pages
}

function markdownBody(text: string): string[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  const frontmatterEnd = lines[0]?.trimEnd() === '---' ? lines.findIndex((line, i) => i > 0 && /^---[ \t]*$/.test(line)) : -1
  let fence: { marker: string; quoteDepth: number } | undefined
  // Keep the blank lines left by skipped blocks so findings use the original line numbers.
  return lines.map((line, index) => {
    if (index <= frontmatterEnd || !line.trim()) return ''
    const quote = /^(?: {0,3}>[ \t]?)+/.exec(line)?.[0] ?? ''
    const quoteDepth = quote.split('>').length - 1
    const content = line.slice(quote.length)
    if (fence && quoteDepth < fence.quoteDepth) fence = undefined
    if (fence) {
      const end = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(content)?.[1]
      if (quoteDepth === fence.quoteDepth && end?.startsWith(fence.marker)) fence = undefined
      return ''
    }
    const start = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(content)
    if (start?.[1] && (!start[1].startsWith('`') || !start[2]?.includes('`'))) {
      fence = { marker: start[1], quoteDepth }
      return ''
    }
    return line
  })
}

function escaped(text: string, index: number): boolean {
  let start = index
  while (text[start - 1] === '\\') start--
  return (index - start) % 2 === 1
}

function maskCodeSpans(text: string): string {
  return text.replace(/[^\n]+(?:\n[^\n]+)*/g, paragraph => {
    const ticks = [...paragraph.matchAll(/`+/g)]
    const nextByLength = new Map<number, number>()
    const closing: (number | undefined)[] = []
    for (let i = ticks.length - 1; i >= 0; i--) {
      const length = ticks[i]?.[0].length ?? 0
      closing[i] = nextByLength.get(length)
      nextByLength.set(length, i)
    }
    let result = ''
    let offset = 0
    for (let i = 0; i < ticks.length; i++) {
      const open = ticks[i]
      const closeIndex = closing[i]
      if (!open || closeIndex === undefined || escaped(paragraph, open.index)) continue
      const close = ticks[closeIndex]
      if (!close) continue
      const end = close.index + close[0].length
      result += paragraph.slice(offset, open.index) + paragraph.slice(open.index, end).replace(/[^\n]/g, ' ')
      offset = end
      i = closeIndex
    }
    return result + paragraph.slice(offset)
  })
}

function headingSlug(heading: string): string {
  return heading.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replace(/ /g, '-')
}

function anchorsIn(lines: string[], visible: string[]): Set<string> {
  const anchors = new Set<string>()
  const headings = new Set<string>()
  const nextSuffix = new Map<string, number>()
  for (const tag of visible.join('\n').matchAll(/<a\b[^>]*>/gi)) {
    for (const attribute of tag[0].matchAll(/\s+(?:id|name)\s*=\s*(?:"([^"]+)"|'([^']+)')/gi)) {
      anchors.add(attribute[1] ?? attribute[2] ?? '')
    }
  }
  for (const [index, rawLine] of lines.entries()) {
    const line = rawLine.replace(/^(?: {0,3}>[ \t]?)+/, '')
    const visibleLine = (visible[index] ?? '').replace(/^(?: {0,3}>[ \t]?)+/, '')
    const heading = /^ {0,3}#{1,6}(?:[ \t]|$)/.exec(visibleLine)
    const setext = /^ {0,3}(?:=+|-+)[ \t]*$/.test(lines[index + 1] ?? '') &&
      line.trim() && (visible[index] ?? '').trim() && !/^ {0,3}(?:[-*+]\s|\[.*\]:|(?:[-*_=][ \t]*){3,})/.test(line)
    if (!heading && !setext) continue
    const label = heading ? line.slice(heading[0].length).replace(/[ \t]+#+[ \t]*$/, '').trim() : line.trim()
    // Heading links contribute their label, and HTML tags contribute no text.
    const base = headingSlug(label.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<\/?[a-z][^>]*>/gi, ''))
    let slug = base
    let suffix = nextSuffix.get(base) ?? 1
    while (headings.has(slug)) slug = `${base}-${suffix++}`
    nextSuffix.set(base, suffix)
    headings.add(slug)
    anchors.add(slug)
  }
  return anchors
}

function destinationAt(text: string, start: number, reference: boolean): string | undefined {
  const opening = /^[ \t]*(?:\n[ \t]*)?/.exec(text.slice(start))?.[0] ?? ''
  const from = start + opening.length
  const angle = /^<([^<>\n]*)>/.exec(text.slice(from))
  let end = from
  if (angle) end += angle[0].length
  else {
    let depth = 0
    for (const character of text.slice(from)) {
      if (/\s/.test(character)) break
      if (!escaped(text, end)) {
        if (character === ')' && depth === 0) break
        if (character === '(') depth++
        if (character === ')') depth--
      }
      end += character.length
    }
    if (depth !== 0 || text[from] === '<') return undefined
  }
  const after = text.slice(end)
  const title = /^(?:[ \t\n]+(?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\([^()\n]*\)))?/.exec(after)?.[0] ?? ''
  const rest = after.slice(title.length)
  const closed = reference ? /^[ \t]*(?:\n|$)/.test(rest) : /^[ \t]*(?:\n[ \t]*)?\)/.test(rest)
  if (closed && (!reference || end > from)) return angle?.[1] ?? text.slice(from, end)
  return undefined
}

function* markdownLinks(text: string) {
  // The lookahead lets a linked image contribute both its own target and the surrounding link.
  const links = /(?=^( {0,3}\[(?:\\.|[^\[\]\\\n])+\]:)|((?<!\[)\[(?:\\.|[^\[\]\\]|\[(?:\\.|[^\[\]\\])*\])*\]\())/gm
  let line = 1
  let offset = 0
  for (const match of text.matchAll(links)) {
    const prefix = match[1] ?? match[2]
    if (!prefix || escaped(text, match.index)) continue
    const target = destinationAt(text, match.index + prefix.length, match[1] !== undefined)
    if (target === undefined) continue
    for (; offset < match.index; offset++) if (text[offset] === '\n') line++
    yield { line, target }
  }
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

function targetEntry(repo: string, relative: string) {
  // Check each component before descending so neither a linked folder nor a linked file is followed.
  let current = repo
  const parts = relative ? relative.split(path.sep) : []
  for (const [index, part] of parts.entries()) {
    current = path.join(current, part)
    const entry = entryAt(current)
    if (index === parts.length - 1) return entry
    if (!entry?.isDirectory()) return undefined
  }
  return entryAt(current)
}

/** Local destinations in docs/ and the root README, reported in path and source order. */
export function checkLinks(repo: string): string[] {
  const pages = entryAt(path.join(repo, 'docs'))?.isDirectory() ? markdownPages(repo, 'docs') : []
  if (entryAt(path.join(repo, 'README.md'))?.isFile()) pages.push('README.md')
  const anchorCache = new Map<string, Set<string>>()
  const problems: string[] = []

  for (const page of pages.sort()) {
    const source = path.resolve(repo, page)
    const lines = markdownBody(readFileSync(source, 'utf8'))
    const visible = maskCodeSpans(lines.join('\n'))
    for (const { line, target } of markdownLinks(visible)) {
      if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(target)) continue
      const hash = target.indexOf('#')
      const pathname = target.slice(0, hash < 0 ? target.length : hash).split('?')[0] ?? ''
      const local = decode(pathname.replace(/\\([()])/g, '$1'))
      const file = local ? path.resolve(path.dirname(source), local) : source
      const relative = path.relative(repo, file)
      const finding = `${page}:${line}: ${target}`
      if (path.isAbsolute(relative) || relative === '..' || relative.startsWith('..' + path.sep)) {
        problems.push(`${finding}: outside the repository`)
        continue
      }
      const entry = local.includes('\0') ? undefined : targetEntry(repo, relative)
      if (!entry?.isFile() && !entry?.isDirectory()) {
        problems.push(`${finding}: missing file`)
        continue
      }
      // Fragments in non-Markdown files belong to other formats and are outside this check.
      if (hash < 0 || !entry.isFile() || !file.endsWith('.md')) continue
      const anchor = decode(target.slice(hash + 1))
      if (!anchor) continue
      let anchors = anchorCache.get(file)
      if (!anchors) {
        const body = file === source ? lines : markdownBody(readFileSync(file, 'utf8'))
        anchors = anchorsIn(body, file === source ? visible.split('\n') : maskCodeSpans(body.join('\n')).split('\n'))
        anchorCache.set(file, anchors)
      }
      if (!anchors.has(anchor)) problems.push(`${finding}: missing anchor`)
    }
  }
  return problems
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const fail = args.length === 1 && args[0] === '--fail'
  if (args.length > 0 && !fail) {
    console.log('Usage: node tools/verify/links.ts [--fail]')
    process.exitCode = 2
  } else {
    const problems = checkLinks(path.resolve(import.meta.dirname, '../..'))
    for (const problem of problems) console.log(`LINKS [${RULE}] ${problem}`)
    console.log(`LINKS: ${problems.length} broken link(s)${fail ? '' : ' (report-only)'}`)
    process.exitCode = fail && problems.length > 0 ? 1 : 0
  }
}
