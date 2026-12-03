import type { LibraryConfig } from './config.ts'

type Grant = LibraryConfig['publishers']['sites'][number]

/** Both ports report the identity a file requested and the one it can use. */
export function publisherProblem(grant: Grant | undefined, module: string | null, component: string | null): string | null {
  const claimed = module !== null && component !== null
  if (grant && claimed && module === grant.module && component === grant.component) return null
  const request = claimed ? 'requested publisher ' + module + '/' + component : 'publisher requires a direct call with two literal names'
  return request + (grant ? '; this file may request ' + grant.module + '/' + grant.component : '; this file has no publisher grant')
}
