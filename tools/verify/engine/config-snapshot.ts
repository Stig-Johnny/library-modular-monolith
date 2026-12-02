import { createHash } from 'node:crypto'
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs'
import { TextDecoder } from 'node:util'
import { configPath, parseConfigJson } from './config-data.ts'

/** Before a build, only parse bytes that match the pair of hashes reviewed with the adapter.
 * The regular-file descriptor and bounded read also handle replacement during a directory walk.
 * The same buffer supplies the digest and the parser, including on a writable checkout. */
export function reviewedConfig(repo: string, file: string, expected: string): unknown {
  const fd = openSync(configPath(repo, file), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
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
