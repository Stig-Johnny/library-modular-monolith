// Local demo composition root (D48). The web layer owns the socket and the library owns its flow log.
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createLibrary } from '../apps/node/src/main.ts'
import { serveHttp } from '../apps/node/src/lending/patronprofile/index.ts'
import { compareFlow, loadFlows, readFlowLog } from '../tools/verify/flows.ts'

const flow = 'place-on-hold'
const contract = loadFlows(path.resolve(import.meta.dirname, '../docs/architecture'))
  .find(item => item.contract.flow === flow)?.contract
if (!contract) throw new Error('Missing place-on-hold diagram')
const page = readFileSync(new URL('./live-hold.html', import.meta.url), 'utf8')
const json = (value, status = 200) => ({ status, body: JSON.stringify(value) })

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
    return { library, patronId, bookId, libraryBranchId, receipt: null }
  } catch (error) {
    library.close()
    throw error
  }
}

function snapshot(sample) {
  const { library, patronId, bookId, libraryBranchId, receipt } = sample
  const lending = library.lending
  return {
    backend: 'Node', patronId, bookId, libraryBranchId, receipt,
    diagram: contract.messages.map(({ from, to, text, kind }) => ({ from, to, text, kind })),
    state: {
      patronHolds: lending.patronHolds(patronId).length,
      available: lending.findAvailableBook(bookId) !== null,
      heldByPatron: lending.findBookOnHold(bookId, patronId) !== null,
      sheet: lending.sheetHolds().find(row => row.bookId === bookId && row.patronId === patronId)?.status ?? null,
    },
  }
}

export async function startDemo() {
  const dir = mkdtempSync(path.join(tmpdir(), 'library-live-hold-'))
  let sample
  let authority
  try {
    sample = newSample(dir)
    const listener = await serveHttp(request => {
      if (request.host !== authority) return json({ reason: 'Unexpected host' }, 403)
      if (request.method === 'GET' && request.path === '/') {
        return { status: 200, contentType: 'text/html; charset=utf-8', body: page }
      }
      if (request.method === 'GET' && request.path === '/demo/sample') return json(snapshot(sample))
      if (request.method !== 'POST') return json({ reason: 'No such route' }, 404)
      if (request.origin !== 'http://' + authority) return json({ reason: 'Unexpected origin' }, 403)
      if (request.path === '/demo/sample') {
        const previous = sample
        sample = newSample(dir)
        previous.library.close()
        return json(snapshot(sample))
      }
      if (request.path !== '/profiles/' + sample.patronId + '/holds') return json({ reason: 'Unknown sample' }, 404)
      const { library } = sample
      sample.receipt = null
      library.recordFlow(flow)
      const result = library.http(request)
      library.drain()
      const file = path.join(dir, 'node', flow + '.jsonl')
      const messages = readFlowLog(readFileSync(file, 'utf8'), file)
      sample.receipt = {
        status: result.status, messages,
        differences: result.status === 200 ? compareFlow(contract, messages, 'full') : null,
      }
      return result
    }, { host: '127.0.0.1', port: 0 })
    authority = '127.0.0.1:' + listener.port
    return {
      origin: 'http://' + authority,
      async close() {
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
  const demo = await startDemo()
  console.log('Open ' + demo.origin + ' to place a hold.')
  const stop = () => { void demo.close() }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}
