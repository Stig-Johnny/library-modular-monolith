import { createHash } from 'node:crypto'
import { closeSync, constants, existsSync, fstatSync, openSync, readSync } from 'node:fs'
import { TextDecoder } from 'node:util'
import { parseConfigJson, relativePath } from './config-data.ts'

// Node exposes directory descriptors through procfs on the Linux workers.
const descriptors = existsSync('/proc/self/fd') ? '/proc/self/fd' : '/dev/fd'
const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK

/** Hold the directory containing both policies. Each component is opened beneath the
 * previous descriptor, so replacing a directory entry cannot redirect the next open. */
export function withConfigDirectory<T>(repo: string, directory: string, read: (fd: number) => T): T {
  const parts = relativePath(directory, 'configuration directory').split('/')
  let parent = openSync(repo, flags | constants.O_DIRECTORY)
  const handles = [parent]
  try {
    for (const part of parts) {
      parent = openSync(descriptors + '/' + parent + '/' + part, flags | constants.O_DIRECTORY)
      handles.push(parent)
    }
    return read(parent)
  } finally { for (const fd of handles.reverse()) closeSync(fd) }
}

/** Before a build, only parse bytes that match the pair of hashes reviewed with the adapter.
 * The same buffer supplies the digest and the parser, including on a writable checkout. */
export function reviewedConfig(directory: number, file: string, expected: string): unknown {
  if (relativePath(file, 'configuration name').includes('/')) throw new Error('expected a configuration basename')
  const fd = openSync(descriptors + '/' + directory + '/' + file, flags)
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.size > 64 * 1024) throw new Error('invalid build configuration file: ' + file)
    const bytes = new Uint8Array(stat.size + 1)
    let length = 0
    while (length < bytes.length) {
      const read = readSync(fd, bytes, length, bytes.length - length, null)
      if (!read) break
      length += read
    }
    const snapshot = bytes.subarray(0, length)
    if (length !== stat.size || createHash('sha256').update(snapshot).digest('hex') !== expected) {
      throw new Error('build configuration differs from its reviewed snapshot: ' + file)
    }
    return parseConfigJson(new TextDecoder('utf-8', { fatal: true }).decode(snapshot))
  } finally { closeSync(fd) }
}
