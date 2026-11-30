// The patron profile's HTTP routes (J07-3): the original's POST /profiles/{patronId}/holds
// (PatronProfileController.java) with its body, and the status codes this port uses instead of
// the original's 500 for every rejection (F7). The happy path and its flow log are in
// test/flows/place-on-hold.test.ts; these tests call library.http, and one serves a real socket.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { addCopy, flowLogFile, openTestLibrary } from '../support/library.ts'
import type { Library } from '../../src/main.ts'

// A JSON object whose only key is reason, with some text: the exact text is the use case's.
const REASON_BODY = new RegExp('^\\{"reason":"[^"]+"\\}$')

function hold(library: Library, patronId: string, body: string): { status: number; body: string } {
  return library.http({ method: 'POST', path: `/profiles/${patronId}/holds`, body })
}

function holdBody(bookId: string, numberOfDays: string): string {
  return `{"bookId":"${bookId}","libraryBranchId":"branch-1","numberOfDays":${numberOfDays}}`
}

test('J07-3: a hold the policy rejects returns 422 with the policy reason and changes nothing', () => {
  const { library } = openTestLibrary()
  const copy = addCopy(library, { isbn: '0321125215', bookType: 'Restricted', libraryBranchId: 'branch-1' })
  library.drain()
  const { patronId } = library.lending.createPatron({ patronType: 'Regular' })

  const response = hold(library, patronId, holdBody(copy, '3'))
  library.drain()

  assert.deepEqual(response, { status: 422, body: '{"reason":"Regular patrons cannot hold restricted books"}' })
  assert.deepEqual(library.lending.patronHolds(patronId), [])
  assert.deepEqual(library.lending.sheetHolds(), [])
  library.close()
})

test('J07-3: an open-ended hold leaves numberOfDays out, and a researcher may place one', () => {
  const { library } = openTestLibrary()
  const copy = addCopy(library, { isbn: '0321125215', bookType: 'Circulating', libraryBranchId: 'branch-1' })
  library.drain()
  const { patronId } = library.lending.createPatron({ patronType: 'Researcher' })

  const response = hold(library, patronId, `{"bookId":"${copy}","libraryBranchId":"branch-1"}`)
  library.drain()

  assert.deepEqual(response, { status: 200, body: '' })
  assert.deepEqual(library.lending.patronHolds(patronId), [{ bookId: copy, libraryBranchId: 'branch-1', till: null }])
  library.close()
})

test('J07-3: a hold for a patron the library does not know returns 404', () => {
  const { library } = openTestLibrary()
  const copy = addCopy(library, { isbn: '0321125215', bookType: 'Circulating', libraryBranchId: 'branch-1' })
  library.drain()

  assert.deepEqual(hold(library, 'id-999', holdBody(copy, '3')), { status: 404, body: '{"reason":"patron not found"}' })
  library.close()
})

test('J07-3: a malformed hold request returns 400 with a reason and changes nothing', () => {
  const { library } = openTestLibrary()
  const copy = addCopy(library, { isbn: '0321125215', bookType: 'Circulating', libraryBranchId: 'branch-1' })
  library.drain()
  const { patronId } = library.lending.createPatron({ patronType: 'Regular' })

  const malformed = [
    'not json',
    '[]',
    '{}',
    `{"libraryBranchId":"branch-1","numberOfDays":3}`,
    `{"bookId":"${copy}","numberOfDays":3}`,
    `{"bookId":"${copy}","libraryBranchId":"","numberOfDays":3}`,
    `{"bookId":7,"libraryBranchId":"branch-1","numberOfDays":3}`,
    holdBody(copy, '0'),
    holdBody(copy, '1.5'),
    holdBody(copy, '366'),
    holdBody(copy, '200000000'),
    holdBody(copy, '"3"'),
    `{"bookId":"${copy}","libraryBranchId":"branch-1","numberOfDays":3,"extra":true}`,
  ]
  for (const body of malformed) {
    const response = hold(library, patronId, body)
    assert.equal(response.status, 400, body)
    assert.match(response.body, REASON_BODY, body)
  }
  library.drain()

  assert.deepEqual(library.lending.patronHolds(patronId), [])
  assert.deepEqual(library.lending.sheetHolds(), [])
  library.close()
})

test('J07-3: an unknown route returns 404 and another method on the holds route returns 405', () => {
  const { library } = openTestLibrary()

  assert.deepEqual(library.http({ method: 'GET', path: '/nothing-here', body: '' }).status, 404)
  assert.deepEqual(library.http({ method: 'POST', path: '/profiles/id-1/holds/extra', body: '' }).status, 404)
  assert.deepEqual(library.http({ method: 'POST', path: '/profiles//holds', body: '' }).status, 404)
  assert.deepEqual(library.http({ method: 'PUT', path: '/profiles/id-1/holds', body: '' }).status, 405)
  library.close()
})

test('J07-3: only a request on a route is recorded, from the request on', () => {
  const { library, flowLogDir } = openTestLibrary()
  addCopy(library, { isbn: '0321125215', bookType: 'Restricted', libraryBranchId: 'branch-1' })
  library.drain()
  const { patronId } = library.lending.createPatron({ patronType: 'Regular' })

  library.recordFlow('place-on-hold')
  library.http({ method: 'GET', path: '/nothing-here', body: '' })
  hold(library, patronId, 'not json')
  library.drain()

  // The malformed request reached the route, so it is the one line; it never reached patron.
  assert.equal(
    readFileSync(flowLogFile(flowLogDir, 'place-on-hold'), 'utf8'),
    '{"flow":"place-on-hold","seq":1,"sender":"actor","receiver":"patronprofile","kind":"call","name":"POST /profiles/{patronId}/holds","publication":null}\n',
  )
  library.close()
})

test('J07-3: the same routes are served on a real socket', async () => {
  const { library } = openTestLibrary()
  const copy = addCopy(library, { isbn: '0321125215', bookType: 'Circulating', libraryBranchId: 'branch-1' })
  library.drain()
  const { patronId } = library.lending.createPatron({ patronType: 'Regular' })

  const listener = await library.listen({ host: '127.0.0.1', port: 0 })
  try {
    const placed = await fetch(`http://127.0.0.1:${listener.port}/profiles/${patronId}/holds`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: holdBody(copy, '3'),
    })
    assert.equal(placed.status, 200)
    assert.equal(await placed.text(), '')

    const rejected = await fetch(`http://127.0.0.1:${listener.port}/profiles/${patronId}/holds`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: holdBody(copy, '3'),
    })
    assert.equal(rejected.status, 422)
    assert.equal(rejected.headers.get('content-type'), 'application/json')
    assert.equal(await rejected.text(), '{"reason":"patron already holds this book"}')
  } finally {
    await listener.close()
  }
  library.drain()
  library.close()
})
