// Image entry point. The browser never reaches this listener. Each container runs one selected backend.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { duplicateHold } from './duplicate-hold.mjs'
import { startDemo } from '../live-hold.mjs'

function csharp() {
  const child = spawn('dotnet', ['exec', '/opt/library/host/Library.Demo.dll'], { stdio: ['ignore', 'pipe', 'inherit'] })
  const origin = new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(new Error('C# startup timed out')) }, 20_000)
    child.once('error', error => { clearTimeout(timer); reject(error) })
    child.once('exit', () => { clearTimeout(timer); reject(new Error('C# stopped during startup')) })
    const output = createInterface({ input: child.stdout })
    output.on('line', line => {
      const address = /^Open (http:\/\/127\.0\.0\.1:[1-9]\d{0,4})$/.exec(line)
      if (address) { clearTimeout(timer); resolve(address[1]) }
    })
  })
  return { child, origin }
}

export async function serveBackend(backend, revision, { host = '0.0.0.0', port = 8080, dotnetOrigin } = {}) {
  if (!['node', 'dotnet'].includes(backend) || !/^[0-9a-f]{40}$/.test(revision)) throw new Error('Invalid release or backend')
  const dotnet = backend === 'dotnet' && !dotnetOrigin ? csharp() : null
  let demo
  let csharpOrigin
  try { csharpOrigin = dotnet ? await dotnet.origin : dotnetOrigin; demo = await startDemo(csharpOrigin) }
  catch (error) { dotnet?.child.kill(); throw error }
  let healthy = true
  dotnet?.child.on('exit', () => { healthy = false })
  const server = createServer(async (req, res) => {
    res.setHeader('cache-control', 'no-store')
    res.setHeader('x-library-release', revision)
    const path = req.url
    if (path === '/health' && req.method === 'GET') {
      res.writeHead(healthy ? 204 : 503).end(); return
    }
    if (!/^(\/demo\/(sample|sheet|events|books|copies|patrons|duplicate-hold)|\/profiles\/[a-zA-Z0-9_-]{1,80}\/holds)$/.test(path) || !['GET', 'POST'].includes(req.method)) { res.writeHead(404).end(); return }
    const abort = new AbortController()
    res.once('close', () => abort.abort())
    try {
      if (path === '/demo/duplicate-hold' && req.method !== 'POST') { res.writeHead(404).end(); return }
      if (path === '/demo/duplicate-hold' && backend === 'node') {
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify(duplicateHold()))
        return
      }
      const origin = path === '/demo/duplicate-hold' ? csharpOrigin : demo.origin
      const route = path === '/demo/duplicate-hold' ? path : '/api/' + backend + path
      const headers = { origin, 'content-type': 'application/json' }
      if (req.headers['last-event-id']) headers['last-event-id'] = req.headers['last-event-id']
      const reply = await fetch(origin + route, { method: req.method, headers, body: req.method === 'POST' ? req : undefined, duplex: 'half', signal: abort.signal, redirect: 'error' })
      res.statusCode = reply.status
      if (reply.headers.has('content-type')) res.setHeader('content-type', reply.headers.get('content-type'))
      if (path === '/demo/sample' && reply.ok && backend === 'node') {
        const sample = await reply.json()
        res.end(JSON.stringify({ ...sample, hasDotnet: true }))
      } else if (reply.body) await pipeline(Readable.fromWeb(reply.body), res, { signal: abort.signal })
      else res.end()
    } catch { if (!res.headersSent) res.writeHead(502); res.end() }
  })
  async function close() {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
    try { await demo.close() } finally { dotnet?.child.kill() }
  }
  try { await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve) }) }
  catch (error) { await close(); throw error }
  return { server, close }
}

if (import.meta.main) {
  // The image build stores the reviewed source SHA here. Runtime configuration cannot change it.
  const revision = readFileSync('/opt/library/REVISION', 'utf8').trim()
  const { close } = await serveBackend(process.argv[2], revision)
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { void close() })
}
