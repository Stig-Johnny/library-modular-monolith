import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createLibrary } from '../../apps/node/src/main.ts'
import { readFlowLog } from '../../tools/verify/flows.ts'

// A fresh synthetic case keeps the visitor's interactive sample intact. Delivery starts after both decisions.
export function duplicateHold() {
  const dir = mkdtempSync(path.join(tmpdir(), 'observe-duplicate-'))
  let library
  try {
    library = createLibrary({ catalogueDatabase: ':memory:', lendingDatabase: ':memory:', clock: { now: Date.now }, ids: { next: randomUUID }, flowLog: { dir } })
    const { catalogue, lending } = library
    const isbn = '0321125215'
    if (!catalogue.addBook({ isbn, title: 'Observation', author: 'Library' }).ok) throw new Error('Invalid sample book')
    const copy = catalogue.addBookInstance({ isbn, bookType: 'Circulating', libraryBranchId: 'west' })
    if (!copy.ok) throw new Error('Invalid sample copy')
    const bookId = copy.value.id
    const first = lending.createPatron({ patronType: 'Regular' }).patronId
    const second = lending.createPatron({ patronType: 'Regular' }).patronId
    library.drain()
    library.recordFlow('duplicate-hold')
    for (const patronId of [first, second]) {
      if (!lending.placeOnHold({ patronId, bookId, holdDays: 3 }).ok) throw new Error('Expected two stale-view holds')
    }
    library.drain()
    const file = path.join(dir, 'node', 'duplicate-hold.jsonl')
    const rows = lending.sheetHolds().filter(row => row.bookId === bookId)
    return { status: 200, messages: readFlowLog(readFileSync(file, 'utf8'), file), state: {
      heldByFirst: lending.findBookOnHold(bookId, first) !== null, heldBySecond: lending.findBookOnHold(bookId, second) !== null,
      firstHolds: lending.patronHolds(first).length, secondHolds: lending.patronHolds(second).length,
      firstSheet: rows.find(row => row.patronId === first)?.status, secondSheet: rows.find(row => row.patronId === second)?.status,
    } }
  } finally { try { library?.close() } finally { rmSync(dir, { recursive: true, force: true }) } }
}
