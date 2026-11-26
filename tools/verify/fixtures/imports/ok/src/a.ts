import { b } from './b.ts'
export { c } from './c.ts'
import type { D } from './d.ts'
import path from 'node:path'

export type A = { b: typeof b; d: D; p: typeof path }
