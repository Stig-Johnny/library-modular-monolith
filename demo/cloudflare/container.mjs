import { idleDuration } from './admission.mjs'
import { problem } from './gateway.mjs'

export class SampleContainer {
  constructor(ctx, revision) {
    this.ctx = ctx
    this.revision = revision
    if (ctx.container.running) ctx.blockConcurrencyWhile(() => ctx.container.setInactivityTimeout(idleDuration))
  }
  starting = null
  streamOpen = false

  async ready() {
    const container = this.ctx.container
    if (!container.running) {
      // Default scheduling uses the image and size from config. Native start() defaults Internet access to false.
      container.start()
      await container.setInactivityTimeout(idleDuration)
    }
    const port = container.getTcpPort(8080)
    const deadline = performance.now() + 30_000
    for (;;) {
      const remaining = Math.ceil(deadline - performance.now())
      if (remaining <= 0) break
      let respondingRevision
      try {
        const health = await port.fetch('http://container/health', { signal: AbortSignal.timeout(Math.min(1000, remaining)) })
        await health.body?.cancel()
        if (health.ok) respondingRevision = health.headers.get('x-library-release')
      } catch { /* The process may still be starting. Only the readiness check is retried. */ }
      if (respondingRevision === this.revision) return port
      if (respondingRevision !== undefined) throw new Error('Backend revision differs from the edge')
      await new Promise(resolve => setTimeout(resolve, Math.max(0, Math.min(200, deadline - performance.now()))))
    }
    throw new Error('Backend is unavailable at the requested revision')
  }

  async extend(until) {
    if (!this.ctx.container.running || !Number.isSafeInteger(until) || until <= Date.now()) return
    const existing = await this.ctx.storage.getAlarm()
    if (!existing || until > existing) await this.ctx.storage.setAlarm(until)
  }

  async alarm() {
    const scheduled = await this.ctx.storage.getAlarm()
    if ((!scheduled || scheduled <= Date.now()) && this.ctx.container.running) await this.ctx.container.destroy()
  }

  async fetch(request) {
    const until = Number(request.headers.get('x-lease-until'))
    if (!Number.isSafeInteger(until) || until <= Date.now()) return problem(401)
    if (!/^[0-9a-f]{40}$/.test(this.revision)) return problem(503)
    const stream = new URL(request.url).pathname === '/demo/events'
    if (stream && this.streamOpen) return problem(429)
    if (stream) this.streamOpen = true
    let piping = false
    try {
      const existing = await this.ctx.storage.getAlarm()
      if (!existing || until > existing) await this.ctx.storage.setAlarm(until)
      this.starting ??= this.ready().finally(() => { this.starting = null })
      const port = await this.starting
      const remaining = until - Date.now()
      if (remaining <= 0) return problem(401)
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(Math.min(remaining, stream ? 60_000 : 10_000))])
      const headers = new Headers(request.headers)
      headers.delete('x-lease-until')
      const reply = await port.fetch(request.url, { method: request.method, headers, body: request.body, redirect: 'manual', signal })
      if (reply.headers.get('x-library-release') !== this.revision || (reply.status >= 300 && reply.status < 400)) {
        await reply.body?.cancel()
        return problem(503)
      }
      const safe = new Headers({ 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' })
      safe.set('x-library-release', reply.headers.get('x-library-release'))
      safe.set('content-type', stream && reply.ok ? 'text/event-stream; charset=utf-8' : 'application/json; charset=utf-8')
      if (stream && reply.ok && reply.body) {
        // Propagate browser cancellation, timeout, and EOF to the backend subscription.
        const bridge = new TransformStream()
        piping = true
        this.ctx.waitUntil(reply.body.pipeTo(bridge.writable, { signal }).catch(() => {}).finally(() => { this.streamOpen = false }))
        return new Response(bridge.readable, { status: reply.status, headers: safe })
      }
      return new Response(reply.body, { status: reply.status, headers: safe })
    } catch { return problem(503) }
    finally { if (stream && !piping) this.streamOpen = false }
  }
}
