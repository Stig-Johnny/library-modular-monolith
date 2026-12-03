// Local demo composition root (D48). The web layer owns the socket and the library owns its flow log.
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createLibrary } from '../apps/node/src/main.ts'
import { serveHttp } from '../apps/node/src/lending/patronprofile/index.ts'
import { compareFlow, loadFlows, readFlowLog } from '../tools/verify/flows.ts'
import { eventStream, relayEvents } from './event-stream.mjs'
import { json, libraryAction } from './library-actions.mjs'

const flow = 'place-on-hold'
const contracts = new Map(loadFlows(path.resolve(import.meta.dirname, '../docs/architecture'))
  .map(item => [item.contract.flow, item.contract]))
const contract = contracts.get(flow)
const copyContract = contracts.get('add-book-instance')
if (!contract || !copyContract) throw new Error('Missing demo flow diagram')
const page = readFileSync(new URL('./live-hold.html', import.meta.url), 'utf8')

function newSample(dir) {
  const library = createLibrary({
    catalogueDatabase: ':memory:', lendingDatabase: ':memory:',
    clock: { now: Date.now }, ids: { next: randomUUID }, flowLog: { dir },
  })
  try {
    const isbn = '0321125215'
    const book = library.catalogue.addBook({ isbn, title: 'Domain-Driven Design', author: 'Eric Evans' })
    if (!book.ok) throw new Error('Could not catalogue the sample book')
    const libraryBranchId = 'central'
    const copy = library.catalogue.addBookInstance({ isbn, bookType: 'Circulating', libraryBranchId })
    if (!copy.ok) throw new Error('Could not add the sample copy')
    library.drain()
    const { patronId } = library.lending.createPatron({ patronType: 'Regular' })
    const bookId = copy.value.id
    return { library, patronId, bookId, libraryBranchId, title: book.value.title,
      titles: new Map([[isbn, book.value.title]]), receipt: null, copyReceipt: null }
  } catch (error) {
    library.close()
    throw error
  }
}

function snapshot(sample) {
  const { library, patronId, bookId, libraryBranchId, receipt } = sample
  const lending = library.lending
  return {
    backend: 'Node', patronId, bookId, libraryBranchId, receipt, title: sample.title, copyReceipt: sample.copyReceipt,
    state: {
      patronHolds: lending.patronHolds(patronId).length,
      available: lending.findAvailableBook(bookId) !== null,
      heldByPatron: lending.findBookOnHold(bookId, patronId) !== null,
      sheet: lending.sheetHolds().find(row => row.bookId === bookId && row.patronId === patronId)?.status ?? null,
    },
  }
}

const diagram = contract.messages.map(({ from, to, text, kind }) => ({ from, to, text, kind }))

function sampleResponse(sample, hasDotnet) {
  const { receipt } = sample
  if (receipt !== null) {
    receipt.differences = receipt.status === 200 ? compareFlow(contract, receipt.messages, 'full') : null
  }
  if (sample.copyReceipt) sample.copyReceipt.differences = compareFlow(copyContract, sample.copyReceipt.messages, 'full')
  return json({ ...sample, diagram, hasDotnet })
}

async function dotnetResponse(origin, path, request) {
  const sampleRoute = path === '/demo/sample'
  const holdRoute = /^\/profiles\/[a-zA-Z0-9_-]+\/holds$/.test(path)
  const action = ['/demo/books', '/demo/copies', '/demo/patrons'].includes(path) || holdRoute
  if (!(sampleRoute || (path === '/demo/sheet' && request.method === 'GET') || (action && request.method === 'POST'))) return json({ reason: 'No such route' }, 404)
  try {
    const response = await fetch(origin + path, {
      method: request.method, redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { origin, 'content-type': 'application/json' },
      body: request.method === 'POST' ? request.body : undefined,
    })
    if (!sampleRoute || !response.ok) return { status: response.status, body: await response.text() }
    const sample = await response.json()
    for (const [receipt, name] of [[sample.receipt, flow], [sample.copyReceipt, 'add-book-instance']]) {
      if (!receipt) continue
      const lines = receipt.messages.map(message => JSON.stringify(message) + '\n').join('')
      receipt.messages = readFlowLog(lines, name + '.jsonl')
    }
    return sampleResponse(sample, true)
  } catch {
    return json({ reason: 'The C# host did not return a valid response' }, 502)
  }
}

export async function startDemo(dotnetOrigin) {
  if (dotnetOrigin !== undefined) {
    const url = new URL(dotnetOrigin)
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || url.origin !== dotnetOrigin) {
      throw new Error('Use the loopback origin printed by Library.Demo')
    }
  }
  const dir = mkdtempSync(path.join(tmpdir(), 'library-live-hold-'))
  const events = eventStream()
  const relays = new Set()
  let sample
  let authority
  try {
    sample = newSample(dir)
    const listener = await serveHttp(request => {
      if (request.host !== authority) return json({ reason: 'Unexpected host' }, 403)
      if (request.method === 'GET' && request.path === '/') {
        return { status: 200, contentType: 'text/html; charset=utf-8', body: page }
      }
      if (request.method !== 'POST' && request.method !== 'GET') return json({ reason: 'No such route' }, 404)
      if (request.method === 'POST' && request.origin !== 'http://' + authority) return json({ reason: 'Unexpected origin' }, 403)
      const dotnet = !!dotnetOrigin && request.path.startsWith('/api/dotnet/')
      const route = dotnet ? request.path.slice('/api/dotnet'.length) : request.path.replace(/^\/api\/node\//, '/')
      if (request.method === 'GET' && route === '/demo/events') {
        const cursor = request.lastEventId ?? '0'
        if (!/^\d{1,15}$/.test(cursor)) return json({ reason: 'Invalid event cursor' }, 400)
        return dotnet ? relayEvents(dotnetOrigin, Number(cursor), relays) : events.response(Number(cursor))
      }
      if (dotnet) return dotnetResponse(dotnetOrigin, route, request)
      if (request.method === 'GET') {
        if (route === '/demo/sheet') {
          const rows = sample.library.lending.sheetHolds().map(({ bookId, patronId, libraryBranchId, status }) => ({ bookId, patronId, libraryBranchId, status }))
          return json({ rows })
        }
        return route === '/demo/sample' ? sampleResponse(snapshot(sample), !!dotnetOrigin) : json({ reason: 'No such route' }, 404)
      }
      if (route === '/demo/sample') {
        const previous = sample
        sample = newSample(dir)
        events.clear()
        previous.library.close()
        return sampleResponse(snapshot(sample), !!dotnetOrigin)
      }
      const { library } = sample
      const record = (name, action) => {
        library.recordFlow(name)
        const result = action()
        library.drain()
        const file = path.join(dir, 'node', name + '.jsonl')
        const messages = readFlowLog(readFileSync(file, 'utf8'), file)
        events.publish(messages)
        return { result, messages }
      }
      const action = libraryAction(sample, route, request.body, record)
      if (action) return action
      if (route !== '/profiles/' + sample.patronId + '/holds') return json({ reason: 'Unknown sample' }, 404)
      sample.receipt = null
      const { result, messages } = record(flow, () => library.http({ ...request, path: route }))
      sample.receipt = { status: result.status, messages }
      return result
    }, { host: '127.0.0.1', port: 0 })
    authority = '127.0.0.1:' + listener.port
    return {
      origin: 'http://' + authority,
      async close() {
        events.close()
        for (const close of relays) close()
        try { await listener.close() } finally {
          sample.library.close()
          rmSync(dir, { recursive: true, force: true })
        }
      },
    }
  } catch (error) {
    sample?.library.close()
    rmSync(dir, { recursive: true, force: true })
    throw error
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  if (args.length && (args.length !== 2 || args[0] !== '--dotnet')) throw new Error('Usage: node demo/live-hold.mjs [--dotnet http://127.0.0.1:PORT]')
  const demo = await startDemo(args[1])
  console.log('Open ' + demo.origin + ' to place a hold.')
  const stop = () => { void demo.close() }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}
