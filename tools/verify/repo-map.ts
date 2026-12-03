import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { extractContracts, type Contract } from './contracts.ts'
import { codeView, csTokens } from './engine/dotnet-code.ts'
import { exportedNames } from './engine/node-standards.ts'
import { csharpNames, nodeTitles } from './engine/parity.ts'
import { filesUnder } from './engine/source-files.ts'
import { generatedFromInputs } from './generated.ts'
import { tokenize } from './imports.ts'
import { repositoryPolicy } from './repository-config.ts'

function link(label: string, file: string): string {
  return `[${label}](../${file})`
}

function section(title: string, rows: string[]): string {
  return `<details>\n<summary>${title}</summary>\n\n${rows.join('\n')}\n\n</details>`
}

// Public source declarations in the port's file-scoped namespaces. Include implicit interface members.
// Keep the type argument list out of the name of a generic method or return type.
export function csharpSurface(text: string): string[] {
  const names = new Set<string>()
  let publicType = false
  let publicInterface = false
  const source = codeView(text)
  // Positional parameters of public records are public properties, including when their types are generic.
  for (const record of source.matchAll(/^public (?:\w+ )*?record (?:class |struct )?\w+(?:<[^>]+>)?\s*\(([^()]*)\)/gm)) {
    const tokens = csTokens(record[1] ?? '')
    let depth = 0
    let field = ''
    let hasDefault = false
    for (const token of tokens) {
      if (token.value === '<') depth++
      else if (token.value === '>') depth--
      else if (token.value === ',' && depth === 0) {
        if (field) names.add(field)
        field = ''
        hasDefault = false
      } else if (token.value === '=' && depth === 0) hasDefault = true
      else if (token.word && depth === 0 && !hasDefault) field = token.value
    }
    if (field) names.add(field)
  }
  for (const line of source.split('\n')) {
    if (/^(public|internal)\b/.test(line)) {
      publicType = line.startsWith('public ')
      publicInterface = /^public interface\b/.test(line)
    }
    if (!publicType) continue
    const type = /^public (?:\w+ )*?(?:record(?: class| struct)?|class|struct|interface|enum)\s+(\w+)/.exec(line)
    if (type?.[1]) {
      names.add(type[1])
      continue
    }
    const explicit = /^(?:public delegate |    public )/.test(line)
    if (!explicit && !(publicInterface && /^    \w/.test(line))) continue
    const head = line.split(/[({=;]/, 1)[0] ?? ''
    const name = /(\w+)(?:<[\w, ]+>)?\s*$/.exec(head)?.[1]
    if (name) names.add(name)
  }
  return [...names].sort()
}

function nodeSurface(text: string, file: string): string[] {
  const tokens = tokenize(text, file)
  const names = exportedNames(tokens).map(symbol => symbol.name)
  for (const [i, token] of tokens.entries()) {
    if (token.value === 'export' && tokens[i + 1]?.value === '*' && tokens[i + 2]?.value === 'from') {
      names.push('* from ' + tokens[i + 3]?.value)
    }
  }
  return [...new Set(names)].sort()
}

function contractNames(contract: Contract): string[] {
  return contract.kind === 'sequence' ? contract.participants : contract.edges.flatMap(edge => [edge.from, edge.to])
}

export function repositoryMap(repo: string): string {
  const { roots, modules } = repositoryPolicy().library
  const hash = createHash('sha256')
  const inputs = new Map<string, string>()
  function read(file: string): string {
    const text = readFileSync(path.join(repo, file), 'utf8')
    inputs.set(file, text)
    return text
  }
  function files(root: string, extension: string): string[] {
    return filesUnder(path.join(repo, root), extension)
      .filter(file => !file.split('/').some(part => part === 'obj' || part === 'bin'))
      .map(file => root + '/' + file)
  }
  read('tools/verify/config/library.json')
  const contracts = files(roots.contracts, '.md').flatMap(file => extractContracts(read(file), file))
  const scenarioDoc = 'docs/java-reference/README.md'
  const scenarioIds = [...read(scenarioDoc).matchAll(/^\| (S\d+) \|/gm)].map(match => String(match[1]))
  const testsByScenario = new Map<string, Set<string>>()
  const groups = new Map<string, string[]>()
  function row(group: string, value: string): void {
    const rows = groups.get(group) ?? []
    rows.push(value)
    groups.set(group, rows)
  }

  for (const file of [...files(roots.nodeSource, '.ts'), ...files(roots.nodeTests, '.ts'),
    ...files(roots.dotnet, '.cs'), ...files(roots.dotnet, '.csproj')]) {
    const text = read(file)
    const ts = file.endsWith('.ts')
    const project = file.endsWith('.csproj')
    const tests = file.startsWith(roots.nodeTests + '/') || file.startsWith(roots.dotnet + '/' + roots.dotnetTests + '/')
    const parts = file.split('/')
    const group = ts ? (tests ? 'Node tests' : 'Node · ' + (file.endsWith('/' + modules.composition.nodeEntry)
      ? modules.composition.id : file.slice(roots.nodeSource.length + 1).split('/')[0]))
      : '.NET · ' + parts[roots.dotnet.split('/').length + 1]
    let detail = ''
    if (tests && !project) {
      const titles = ts ? nodeTitles(text, file).titles.map(test => test.title) : csharpNames(text)
      const ids = new Set(titles.flatMap(title => title.match(/\bS\d+\b/g) ?? []))
      for (const id of ids) {
        const paths = testsByScenario.get(id) ?? new Set<string>()
        paths.add(file)
        testsByScenario.set(id, paths)
      }
      if (titles.length) detail = ` · ${titles.length} named tests`
    } else if (!project) {
      const symbols = ts ? nodeSurface(text, file) : csharpSurface(text)
      if (symbols.length) detail = ' · ' + symbols.map(name => '`' + name + '`').join(', ')
    }
    row(group, '- ' + link(file.slice((ts ? (tests ? roots.nodeTests : roots.nodeSource) : roots.dotnet).length + 1), file) + detail)
  }
  const modulesList = [modules.composition.id, modules.kernel.id, ...modules.domains.map(domain => domain.id)]
  const ownership = modulesList.map(id => {
    const domain = modules.domains.find(domain => domain.id === id)
    const ids = new Set([id, ...(domain && 'components' in domain.layout ? domain.layout.components.map(c => c.id) : [])])
    const matches = contracts.filter(contract => contractNames(contract).some(node => ids.has(node)) ||
      (contract.name === 'layers' && domain !== undefined) ||
      (contract.name === 'containers' && id === modules.composition.id))
    const links = matches.map(contract => link(contract.kind === 'sequence' ? contract.flow : contract.name, contract.file))
    return '- **' + id + '** · ' + (links.join(', ') || 'composition and shared infrastructure')
  })
  const scenarioRows = scenarioIds.map(id => {
    const paths = [...testsByScenario.get(id) ?? []]
    return '- **' + id + '** · ' + (paths.map(file => link(path.basename(file), file)).join(', ') || 'no test title cites this scenario')
  })
  for (const name of [...inputs.keys()].sort()) hash.update(name + '\0' + inputs.get(name) + '\0')
  const stamp = generatedFromInputs('tools/verify/repo-map.ts', hash.digest('hex'))
  return ['# Repository map', stamp,
    'Open a module or project to find a file and its declared exports or public C# surface. Test counts use the same named cases as the parity check. Star exports point to their defining files.',
    '## Modules and their diagrams', ownership.join('\n'),
    '## Source and tests', ...[...groups.keys()].sort().map(key => section(key, groups.get(key) ?? [])),
    '## Scenarios', link('Scenario definitions', scenarioDoc) + '. A test appears here when its title cites the scenario.',
    scenarioRows.join('\n')].join('\n\n') + '\n'
}

if (import.meta.main) {
  const repo = path.resolve(import.meta.dirname, '../..')
  const markdown = repositoryMap(repo)
  if (process.argv.slice(2).join(' ') === '--check') {
    if (markdown !== readFileSync(path.join(repo, 'docs/repo-map.md'), 'utf8')) {
      throw new Error('docs/repo-map.md is stale; run node tools/verify/repo-map.ts > docs/repo-map.md')
    }
    console.log('Repository map is current.')
  } else if (process.argv.length === 2) process.stdout.write(markdown)
  else throw new Error('Usage: repo-map.ts [--check]')
}
