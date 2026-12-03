import { DurableObject } from 'cloudflare:workers'
import { admit } from './admission.mjs'
import { SampleContainer } from './container.mjs'
import { gateway } from './gateway.mjs'

export default { fetch: gateway }

export class Sessions extends DurableObject {
  access(digest, operation) {
    return this.ctx.storage.transaction(async txn => {
      const state = await txn.get('pilot') ?? {}
      const result = admit(state, digest, operation, Date.now())
      if (result.status < 400) await txn.put('pilot', state)
      return result
    })
  }
}

class Sample extends DurableObject {
  sample = new SampleContainer(this.ctx, this.env.RELEASE_SHA)
  fetch(request) { return this.sample.fetch(request) }
  alarm() { return this.sample.alarm() }
  extend(until) { return this.sample.extend(until) }
}

// Each binding is a distinct application; a visitor's two databases are independent.
export class NodeSample extends Sample {}
export class DotnetSample extends Sample {}
