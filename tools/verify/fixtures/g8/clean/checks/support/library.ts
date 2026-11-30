// Rule 5: support/library.ts may also make and remove its log directory; reading is allowed anywhere.
import { existsSync, mkdtempSync, readFileSync as read, rmSync, type Stats } from 'node:fs'
import 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const dir = mkdtempSync(path.join(tmpdir(), 'x-'))
const stats: Stats | undefined = undefined
if (existsSync(dir)) read(dir, 'utf8')
rmSync(dir, { recursive: true, force: true })
