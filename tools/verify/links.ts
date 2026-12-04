// Issue #196: CI can check local Markdown destinations without making network requests (ADR 0002).
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { docsPages, entryAt, escaped, markdownBody, maskCodeSpans, runDocsCheck } from './docs-check.ts'

const RULE = 'DOCS-links'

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
  const anchorCache = new Map<string, Set<string>>()
  const problems: string[] = []

  for (const page of docsPages(repo)) {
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
  runDocsCheck({
    file: 'links.ts', label: 'LINKS', rule: RULE,
    summary: 'broken link(s)', check: checkLinks,
  })
}
