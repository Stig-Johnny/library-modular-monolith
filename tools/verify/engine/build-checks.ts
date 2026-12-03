import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { checkCSharp, lineAt } from './dotnet-code.ts'
import { inspectPlacement, type Placement } from './dotnet-placement.ts'

/** `rule` is the id in tools/verify/rules.ts (D52). */
export type BuildFileViolation = { rule: string; file: string; line: number; message: string }

type Pins = Readonly<Record<string, string>>

export type BuildRules = {
  placement: Placement
  pins: Pins
  framework: string
  hostFrameworks: ReadonlyMap<string, string>
  testProject: string
  dotfileAdvice: string
  packages: ReadonlySet<string>
  content: ReadonlyMap<string, string>
  ancestors: readonly string[]
  verifier: string
}

/** The properties a project file may set (C8's allow-list; the rest are in the pinned Directory.Build.props). */
const PROJECT_PROPERTIES = new Set([
  'OutputType', 'RootNamespace', 'AssemblyName', 'Nullable', 'ImplicitUsings', 'TreatWarningsAsErrors',
  'IsPackable', 'EnableMSTestRunner', 'GenerateTestingPlatformEntryPoint',
])

// The VM refuses these directories in the build copy (check-runner.py dotnet_policy).
const FORBIDDEN_DIRECTORIES = new Set(['bin', 'obj', '.config', 'properties', 'artifacts'])
// Review 4, R35, and review 5, R36: plain ASCII names only, so no name can carry a newline or a switch into a
// compiler response file. JavaScript's `$` without the m flag matches only at the very end.
const SAFE_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/

function sha256(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

const TAG = /<(\/?)([A-Za-z_][\w.-]*)((?:\s+[A-Za-z_][\w.:-]*\s*=\s*"[^"<>]*")*)\s*(\/?)>/y
const ATTRIBUTE = /([A-Za-z_][\w.:-]*)\s*=\s*"([^"<>]*)"/g

function attributesOf(source: string): Map<string, string> {
  const attributes = new Map<string, string>()
  for (const match of source.matchAll(ATTRIBUTE)) attributes.set(match[1] ?? '', match[2] ?? '')
  return attributes
}

function sameKeys(attributes: Map<string, string>, keys: string[]): boolean {
  return attributes.size === keys.length && keys.every((key) => attributes.has(key))
}

type LockEntry = { type?: unknown; resolved?: unknown; contentHash?: unknown }

// MSBuild, NuGet, Roslyn and the dotnet host search upward from the project or the working directory for these
// (lowercase names). Every ancestor of the build root within the checkout must be covered.
const ANCESTOR_BUILD_FILES = new Set(['directory.build.props', 'directory.build.targets', 'directory.build.rsp',
  'directory.packages.props', 'directory.solution.props', 'directory.solution.targets', 'global.json', 'nuget.config',
  '.editorconfig', '.globalconfig'])

function isPinned(pins: Readonly<Record<string, string>>, file: string): boolean {
  return Object.hasOwn(pins, file)
}

/** `include` (relative to the file `from`, both inside the tree) as a tree path, or null if it leaves the tree. */
function insideTree(from: string, include: string): string | null {
  const parts = from.split('/').slice(0, -1)
  for (const part of include.replaceAll('\\', '/').split('/')) {
    if (part === '..') {
      if (parts.pop() === undefined) return null
    } else if (part !== '.' && part !== '') {
      parts.push(part)
    }
  }
  return parts.join('/')
}

/** The same restricted languages are checked with either the original or the configured policy. */
export function buildReaders(policy: BuildRules) {
  function checkCSharpPlacement(file: string, text: string) {
    return inspectPlacement(policy.placement, file, text)
  }

  /** What C8 rejects in one element, or null. `parent` is the enclosing element's name. */
  function elementProblem(
    name: string,
    parent: string | undefined,
    attributes: Map<string, string>,
    referenceOk: (include: string) => boolean,
    hostFramework: string | undefined,
  ): string | null {
    if (name === 'Project') {
      return parent === undefined && sameKeys(attributes, ['Sdk']) && attributes.get('Sdk') === 'Microsoft.NET.Sdk'
        ? null : 'a project is <Project Sdk="Microsoft.NET.Sdk"> with no other attribute'
    }
    if (name === 'PropertyGroup' || name === 'ItemGroup') {
      return parent === 'Project' && attributes.size === 0 ? null : `<${name}> only directly in <Project>, with no attributes (no Condition)`
    }
    if (parent === 'PropertyGroup') {
      return PROJECT_PROPERTIES.has(name) && attributes.size === 0 ? null : `property <${name}> is not on the allow-list (C8)`
    }
    if (parent === 'ItemGroup' && name === 'PackageReference') {
      const id = `${attributes.get('Include') ?? ''}@${attributes.get('Version') ?? ''}`
      return sameKeys(attributes, ['Include', 'Version']) && policy.packages.has(id)
        ? null : `package ${id} is not a reviewed package at its reviewed version`
    }
    if (parent === 'ItemGroup' && name === 'FrameworkReference') {
      return hostFramework !== undefined && sameKeys(attributes, ['Include']) && attributes.get('Include') === hostFramework
        ? null : 'a FrameworkReference must name the reviewed shared framework in its pinned hosting project'
    }
    if (parent === 'ItemGroup' && name === 'ProjectReference') {
      return sameKeys(attributes, ['Include']) && referenceOk(attributes.get('Include') ?? '')
        ? null : `a ProjectReference names a pinned .csproj inside ${policy.placement.root}`
    }
    return `<${name}> is not allowed in a project file (C8)`
  }

  /** C8's allow-list on one project file. `referenceOk` says whether a ProjectReference path is acceptable. */
  function checkProject(text: string, referenceOk: (include: string) => boolean, file = ''): Array<{ line: number; message: string }> {
    const hostFramework = policy.hostFrameworks.get(file)
    let frameworkCount = 0
    const findings: Array<{ line: number; message: string }> = []
    const source = text.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, ' '))
    const expansion = /\$\(|@\(|%\(/.exec(source)
    if (expansion !== null) {
      findings.push({ line: lineAt(source, expansion.index), message: 'no property functions or $(...), @(...), %(...) expansions in a project file (C8)' })
    }
    const stack: string[] = []
    let index = 0
    while (index < source.length) {
      TAG.lastIndex = index
      const tag = source[index] === '<' ? TAG.exec(source) : null
      if (tag === null) {
        const next = source.indexOf('<', index + 1)
        const end = next === -1 ? source.length : next
        const textOnly = source.slice(index, end)
        // Text only as a property's value: inside an element whose parent is a PropertyGroup.
        if (source[index] === '<' || (textOnly.trim() !== '' && stack[stack.length - 2] !== 'PropertyGroup')) {
          findings.push({ line: lineAt(source, index), message: 'not plain MSBuild XML (C8)' })
          return findings
        }
        index = end
        continue
      }
      const name = tag[2] ?? ''
      if (tag[1] === '/') {
        if (stack.pop() !== name) {
          findings.push({ line: lineAt(source, index), message: `unbalanced </${name}>` })
          return findings
        }
      } else {
        if (name === 'FrameworkReference') frameworkCount++
        const problem = elementProblem(name, stack[stack.length - 1], attributesOf(tag[3] ?? ''), referenceOk, hostFramework)
        if (problem !== null) findings.push({ line: lineAt(source, index), message: problem })
        if (tag[4] !== '/') stack.push(name)
      }
      index += tag[0].length
    }
    if (hostFramework !== undefined && frameworkCount !== 1) {
      findings.push({ line: 1, message: 'the hosting project must declare exactly one FrameworkReference' })
    }
    if (stack.length > 0) findings.push({ line: lineAt(source, source.length), message: `<${stack[stack.length - 1]}> is never closed` })
    return findings
  }

  // ---------------------------------------------------------------- lock files (6.1.2, 6.2.2)

  /** Every package of a packages.lock.json must be a reviewed one with its reviewed contentHash. */
  function checkLockFile(text: string): string[] {
    let parsed: { version?: unknown; dependencies?: Record<string, Record<string, LockEntry>> }
    try {
      parsed = JSON.parse(text)
    } catch {
      return ['not valid JSON']
    }
    const frameworks = Object.keys(parsed.dependencies ?? {})
    if (parsed.version !== 1 || frameworks.length !== 1 || frameworks[0] !== policy.framework) {
      return [`a lock file is version 1 with only ${policy.framework}`]
    }
    const problems: string[] = []
    for (const [id, entry] of Object.entries(parsed.dependencies?.[policy.framework] ?? {})) {
      if (entry.type === 'Project') continue
      const key = `${id}@${String(entry.resolved)}`
      if (!policy.content.has(key)) problems.push(`${key} is not a reviewed package at its reviewed version`)
      else if (entry.contentHash !== policy.content.get(key)) problems.push(`${key} has a contentHash other than the reviewed package's`)
    }
    return problems
  }

  /** Build inputs above the selected root that would affect the build. */
  function checkAncestors(repo: string): BuildFileViolation[] {
    const violations: BuildFileViolation[] = []
    for (const directory of policy.ancestors) {
      for (const name of readdirSync(path.join(repo, directory))) {
        const low = name.toLowerCase()
        if (ANCESTOR_BUILD_FILES.has(low) || low.endsWith('.globalconfig') || low.endsWith('.rsp')) {
          violations.push({
            rule: 'NET-ancestor',
            file: directory === '' ? name : `${directory}/${name}`,
            line: 1,
            message: `a .NET build file above ${policy.placement.root}: the build would read it, so only ${policy.placement.root} may hold build files (review F1)`,
          })
        }
      }
    }
    return violations
  }

  // ---------------------------------------------------------------- the tree

  function walk(root: string, relative: string, files: string[], violations: BuildFileViolation[], pins: Readonly<Record<string, string>>): void {
    for (const entry of readdirSync(path.join(root, relative), { withFileTypes: true })) {
      const rel = relative === '' ? entry.name : `${relative}/${entry.name}`
      const stats = lstatSync(path.join(root, rel))
      if (!SAFE_NAME.test(entry.name) && !isPinned(pins, rel)) {
        violations.push({
          rule: 'NET-tree',
          file: rel,
          line: 1,
          message: entry.name.startsWith('.')
            ? policy.dotfileAdvice
            : 'name not allowed: only A-Z a-z 0-9 _ . - (the VM refuses others, review R35)',
        })
      } else if (stats.isSymbolicLink() || !(stats.isFile() || stats.isDirectory())) {
        violations.push({ rule: 'NET-tree', file: rel, line: 1, message: 'not a regular file or directory' })
      } else if (stats.isDirectory()) {
        if (FORBIDDEN_DIRECTORIES.has(entry.name.toLowerCase())) {
          violations.push({ rule: 'NET-tree', file: rel, line: 1, message: `this directory is not allowed in ${policy.placement.root} (build output or tool settings)` })
        } else {
          walk(root, rel, files, violations, pins)
        }
      } else {
        files.push(rel)
      }
    }
  }

  /** Every violation in the .NET tree at `root`, against the pinned build files `pins` (path -> SHA-256). */
  function checkDotnetTree(root: string, pins: Pins = policy.pins): BuildFileViolation[] {
    const violations: BuildFileViolation[] = []
    const files: string[] = []
    walk(root, '', files, violations, pins)
    const present = new Set(files)
    for (const pinned of Object.keys(pins)) {
      if (!present.has(pinned)) violations.push({ rule: 'NET-pin', file: pinned, line: 1, message: 'a pinned build file is missing' })
    }
    const referenceOk = (from: string) => (include: string): boolean => {
      const target = insideTree(from, include)
      return target !== null && target.endsWith('.csproj') && isPinned(pins, target)
        && (!policy.hostFrameworks.has(target) || from === policy.testProject)
    }
    for (const file of files) {
      const full = path.join(root, file)
      if (isPinned(pins, file)) {
        if (sha256(full) !== pins[file]) {
          violations.push({
            rule: 'NET-pin',
            file,
            line: 1,
            message: `a protected build file (ADR 0005) differs from its pinned SHA-256: only the lead changes it, with ${policy.verifier}/dotnet-build-files.ts and the VM pins`,
          })
        }
        if (file.endsWith('.csproj')) {
          for (const finding of checkProject(readFileSync(full, 'utf8'), referenceOk(file), file)) violations.push({ rule: 'NET-project', file, ...finding })
        }
        if (file.endsWith('packages.lock.json')) {
          for (const message of checkLockFile(readFileSync(full, 'utf8'))) violations.push({ rule: 'NET-lock', file, line: 1, message })
        }
      } else if (!/\.(cs|md)$/.test(file)) {
        violations.push({ rule: 'NET-tree', file, line: 1, message: `only the pinned build files, C# sources (.cs) and Markdown (.md) may be in ${policy.placement.root}; a new project or build file is the lead's, with its pin` })
      }
      if (file.endsWith('.cs')) {
        const source = readFileSync(full, 'utf8')
        for (const finding of checkCSharp(source)) violations.push({ file, ...finding })
        // A pinned file (the MTP entry point) is the lead's, reviewed with its pin.
        if (!isPinned(pins, file)) {
          for (const finding of checkCSharpPlacement(file, source)) violations.push({ file, ...finding })
        }
      }
    }
    return violations.sort((left, right) => (left.file === right.file ? left.line - right.line : left.file < right.file ? -1 : 1))
  }

  return { checkProject, checkLockFile, checkAncestors, checkCSharpPlacement, checkDotnetTree }
}
