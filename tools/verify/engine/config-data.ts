import { lstatSync, readFileSync } from 'node:fs'
import path from 'node:path'

/** Read reviewed JSON. JSON.parse validates the grammar and decodes all values.
 * A second, lexical pass can therefore recognize keys by their following colon.
 * Consume entire strings so punctuation inside a value never affects object scope. */
export function parseConfigJson(text: string): unknown {
  const value: unknown = JSON.parse(text)
  const scopes: Set<string>[] = []
  for (const token of text.matchAll(/("(?:[^"\\]|\\.)*")(\s*:)?|[{}]/g)) {
    if (token[0] === '{') scopes.push(new Set())
    else if (token[0] === '}') scopes.pop()
    else if (token[1] !== undefined && token[2] !== undefined) {
      const key: string = JSON.parse(token[1])
      const scope = scopes.at(-1)
      if (!scope || scope.has(key)) throw new Error('duplicate configuration key: ' + key)
      scope.add(key)
    }
  }
  return value
}

/** Configuration paths are canonical repository-relative names, including dotfiles. */
export function relativePath(value: unknown, label: string): string {
  if (typeof value !== 'string' || /[\\:\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(value)
    || value.split('/').some(part => part === '' || part === '.' || part === '..')) {
    throw new Error(label + ': expected a relative path')
  }
  return value
}

/** Validate a policy path in a stable, trusted tree. lstat rejects links present during the walk.
 * The caller must prevent concurrent changes to the directories and file for the duration
 * of the read. The checker's read-only view alone cannot establish that precondition. */
export function requireRegularConfigFile(repoRoot: string, relativeFile: string): void {
  const parts = relativePath(relativeFile, 'config file').split('/')
  let file = path.resolve(repoRoot)
  if (!lstatSync(file).isDirectory()) throw new Error('configuration root must be a directory')
  for (const [index, part] of parts.entries()) {
    file = path.join(file, part)
    const stat = lstatSync(file)
    if (index === parts.length - 1 ? !stat.isFile() : !stat.isDirectory()) {
      throw new Error(relativeFile + ': expected a regular config file under real directories')
    }
  }
}

export function readConfigFile(repoRoot: string, relativeFile: string): unknown {
  requireRegularConfigFile(repoRoot, relativeFile)
  try {
    return parseConfigJson(readFileSync(path.resolve(repoRoot, relativeFile), 'utf8'))
  } catch (error) {
    throw new Error(relativeFile + ': ' + (error instanceof Error ? error.message : String(error)))
  }
}

export function objectFields(input: unknown, fields: readonly string[], label: string): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error(label + ': expected an object')
  const keys = Object.keys(input)
  const extra = keys.find(key => !fields.includes(key))
  if (extra !== undefined) throw new Error(label + ': unknown field ' + extra)
  const missing = fields.find(key => !Object.hasOwn(input, key))
  if (missing !== undefined) throw new Error(label + ': missing field ' + missing)
  // The object check above establishes that its own string keys index unknown values.
  return input as Record<string, unknown>
}

type Reader<T> = (input: unknown, label: string) => T

/** Infer the decoded field types from the same readers that enforce the exact object shape. */
export function record<S extends Record<string, Reader<unknown>>>(schema: S) {
  return (input: unknown, label: string) => {
    const source = objectFields(input, Object.keys(schema), label)
    const entries = Object.entries(schema).map(([key, read]) => [key, read(source[key], label + '.' + key)])
    // Each own schema key above contributes exactly the value returned by its reader.
    return Object.fromEntries(entries) as { [K in keyof S]: ReturnType<S[K]> }
  }
}

export function listOf<T>(read: Reader<T>): Reader<T[]> {
  return (value, label) => {
    if (!Array.isArray(value)) throw new Error(label + ': expected a list')
    return value.map((item, index) => read(item, label + '[' + index + ']'))
  }
}

export function unique(names: readonly string[], label: string): void {
  if (new Set(names).size !== names.length) throw new Error(label + ': duplicate entry')
}

export function stringsOf(read: Reader<string>): Reader<string[]> {
  return (input, label) => {
    const items = listOf(read)(input, label)
    unique(items, label)
    return items
  }
}

export function spelling(pattern: RegExp): Reader<string> {
  return (input, label) => {
    if (typeof input !== 'string' || !pattern.test(input) || /[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(input)) {
      throw new Error(label + ': invalid spelling')
    }
    return input
  }
}

export function schemaVersion(value: unknown, label: string): 1 {
  if (value !== 1) throw new Error(label + ': unsupported schema version')
  return value
}
