// Hand-written declarations for the Node 24 APIs this repository uses, so `tsc --strict` can check
// the code without @types/node, which is not approved (issue #9; ADR 0002 allows one
// devDependency). Only what the code calls is declared; a new API is added here with its caller.
// Signatures follow the Node 24 documentation.

declare const Buffer: { byteLength(text: string, encoding: 'utf8'): number }

declare module 'node:assert/strict' {
  type AssertPredicate = RegExp | (new (...args: never[]) => Error) | ((error: unknown) => boolean)
  interface Assert {
    (value: unknown, message?: string): asserts value
    ok(value: unknown, message?: string): asserts value
    equal<T>(actual: unknown, expected: T, message?: string): asserts actual is T
    notEqual(actual: unknown, expected: unknown, message?: string): void
    deepEqual<T>(actual: unknown, expected: T, message?: string): asserts actual is T
    match(value: string, pattern: RegExp, message?: string): void
    throws(block: () => unknown, error?: AssertPredicate, message?: string): void
    fail(message?: string): never
  }
  const assert: Assert
  export default assert
}

declare module 'node:test' {
  interface TestContext {
    test(name: string, fn: TestFn): Promise<void>
  }
  type TestFn = (t: TestContext) => void | Promise<void>
  function test(name: string, fn: TestFn): Promise<void>
  export default test
}

declare module 'node:async_hooks' {
  export class AsyncLocalStorage<T> {
    getStore(): T | undefined
    run<R>(store: T, callback: () => R): R
  }
}

declare module 'node:path' {
  function join(...paths: string[]): string
  function resolve(...paths: string[]): string
  function relative(from: string, to: string): string
  function dirname(path: string): string
  function basename(path: string, suffix?: string): string
  function isAbsolute(path: string): boolean
  const sep: string
  const path: {
    join: typeof join
    resolve: typeof resolve
    relative: typeof relative
    dirname: typeof dirname
    basename: typeof basename
    isAbsolute: typeof isAbsolute
    sep: string
  }
  export { join, resolve, relative, dirname, basename, isAbsolute, sep }
  export default path
}

declare module 'node:os' {
  export function tmpdir(): string
}

declare module 'node:crypto' {
  interface Hash {
    update(data: Uint8Array | string): Hash
    digest(encoding: 'hex'): string
  }
  export function createHash(algorithm: 'sha256'): Hash
}

declare module 'node:fs' {
  export const constants: { O_RDONLY: number; O_NOFOLLOW: number; O_NONBLOCK: number; O_DIRECTORY: number }
  export function renameSync(oldPath: string, newPath: string): void
  export function openSync(path: string, flags: number): number
  export function closeSync(fd: number): void
  export function fstatSync(fd: number): Stats & { size: number }
  export function readSync(fd: number, buffer: Uint8Array, offset: number, length: number, position: number | null): number
  export function cpSync(source: string, destination: string, options: { recursive: boolean; filter?: (source: string) => boolean }): void
  interface Stats {
    isFile(): boolean
    isDirectory(): boolean
    isSymbolicLink(): boolean
  }
  interface Dirent {
    name: string
    parentPath: string
    isFile(): boolean
    isDirectory(): boolean
    isSymbolicLink(): boolean
  }
  export function existsSync(path: string): boolean
  export function readFileSync(path: string, encoding: 'utf8'): string
  export function readFileSync(path: string): Uint8Array
  export function writeFileSync(path: string, data: string): void
  export function appendFileSync(path: string, data: string): void
  export function readdirSync(path: string, options: { withFileTypes: true; recursive?: boolean }): Dirent[]
  export function readdirSync(path: string, options?: { recursive?: boolean; encoding?: 'utf8' }): string[]
  export function lstatSync(path: string): Stats
  export function statSync(path: string): Stats
  export function mkdirSync(path: string, options?: { recursive?: boolean }): void
  export function mkdtempSync(prefix: string): string
  export function symlinkSync(target: string, path: string, type?: 'dir' | 'file' | 'junction'): void
  export function readlinkSync(path: string): string
  export function rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void
}
declare module 'node:util' {
  export class TextDecoder {
    constructor(label: string, options: { fatal: boolean })
    decode(bytes: Uint8Array): string
  }
}

// J07-3: the patron-profile web layer serves its routes (G2 allows node:http in web/ only).
declare module 'node:http' {
  interface IncomingMessage {
    readonly headers: { host?: string; origin?: string; 'last-event-id'?: string }
    readonly method: string | undefined
    readonly url: string | undefined
    setEncoding(encoding: 'utf8'): void
    on(event: 'data', listener: (chunk: string) => void): void
    on(event: 'end', listener: () => void): void
    on(event: 'error', listener: (error: Error) => void): void
  }
  interface ServerResponse {
    readonly destroyed: boolean
    readonly headersSent: boolean
    destroy(): void
    once(event: 'close', listener: () => void): void
    write(chunk: string): boolean
    writeHead(status: number, headers: Record<string, string>): void
    end(body: string): void
  }
  interface Server {
    listen(port: number, host: string, callback: () => void): void
    address(): { port: number } | string | null
    close(callback: (error?: Error) => void): void
    once(event: 'error', listener: (error: Error) => void): void
  }
  export function createServer(listener: (request: IncomingMessage, response: ServerResponse) => void): Server
}

declare module 'node:sqlite' {
  type SqlValue = string | number | bigint | null | Uint8Array
  class StatementSync {
    run(...params: SqlValue[]): { changes: number | bigint; lastInsertRowid: number | bigint }
    get(...params: SqlValue[]): Record<string, SqlValue> | undefined
    all(...params: SqlValue[]): Record<string, SqlValue>[]
  }
  class DatabaseSync {
    constructor(path: string)
    readonly isTransaction: boolean
    exec(sql: string): void
    prepare(sql: string): StatementSync
    close(): void
  }
  export { DatabaseSync, StatementSync }
}

interface ImportMeta {
  readonly dirname: string
  readonly filename: string
  readonly main: boolean
}

declare const console: { log(...values: unknown[]): void }

declare const process: {
  readonly execPath: string
  readonly argv: string[]
  readonly env: Record<string, string | undefined>
  exitCode: number | undefined
  exit(code: number): never
  readonly stdout: { write(text: string): boolean }
}
declare module 'node:child_process' {
  export function spawnSync(command: string, args: string[], options: { cwd: string; encoding: 'utf8'; env: Record<string, string> }):
    { status: number | null; stdout: string; stderr: string; error?: Error }
}

declare function structuredClone<T>(value: T): T

// J07-3: one test calls the patron-profile routes over a real socket.
declare function fetch(
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
): Promise<{ readonly status: number; readonly headers: { get(name: string): string | null }; text(): Promise<string> }>
