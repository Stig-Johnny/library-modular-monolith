import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

const html = readFileSync(new URL('./live-hold.html', import.meta.url), 'utf8')
const script = html.match(/<script>([\s\S]+?)<\/script>/)[1]
const delivery = { sender: 'catalogue', receiver: 'book', kind: 'event', name: 'BookInstanceAddedToCatalogue' }
const firstSample = {
  backend: 'Node', hasDotnet: true, title: 'Domain-Driven Design', bookId: 'original', libraryBranchId: 'central',
  patronId: 'p1', receipt: null, copyReceipt: null, diagram: [], state: { available: true, heldByPatron: false, patronHolds: 0 },
}

class Element {
  children = []
  append(...children) { this.children.push(...children) }
  replaceChildren() { this.children = [] }
  addEventListener(name, callback) { this[name] = callback }
}

async function page() {
  const elements = new Map([...html.matchAll(/ id="([^"]+)"/g)].map(([, id]) => [id, new Element()]))
  const el = id => elements.get(id)
  const streams = []
  const pending = []
  const expect = (path, result, status = 200, body = undefined) => pending.push({ path, result, status, body })
  const load = (sample, rows = []) => {
    expect('/demo/sample', sample)
    expect('/demo/sheet', { rows })
  }
  load(firstSample)
  const fetch = async (url, options) => {
    const next = pending.shift()
    assert.ok(next, 'unexpected request ' + url)
    const prefix = el('backend').value === 'dotnet' ? '/api/dotnet' : '/api/node'
    assert.equal(url, prefix + next.path)
    if (next.body) {
      assert.equal(options.method, 'POST')
      assert.deepEqual(JSON.parse(options.body), next.body)
    }
    return { ok: next.status < 400, status: next.status, json: async () => next.result }
  }
  class EventSource {
    constructor(url) { this.url = url; streams.push(this) }
    close() { this.closed = true }
    record(data) { this.onmessage({ data: JSON.stringify(data) }) }
  }
  await runInNewContext(script, { document: { getElementById: el, createElement: () => new Element() }, fetch, EventSource })
  const submit = id => el(id).submit({ preventDefault() {} })
  return { el, submit, streams, expect, load, pending }
}

test('library desk selects the entered title, copy and patron and renders the real sheet and stream', async () => {
  const { el, submit, streams, expect, load, pending } = await page()
  assert.equal(streams.length, 1)
  assert.equal(streams[0].url, '/api/node/demo/events')
  assert.match(el('copy-comparison').textContent, /Add a copy to record/)
  assert.match(el('hold-comparison').textContent, /Place a hold to compare/)

  el('title').value = 'Design Patterns'
  el('author').value = 'Erich Gamma'
  el('isbn').value = '0201633612'
  const book = { isbn: '0201633612', title: 'Design Patterns' }
  expect('/demo/books', book, 201, { ...book, author: 'Erich Gamma' })
  load(firstSample)
  await submit('book-form')
  assert.equal(el('copy-isbn').value, book.isbn)
  assert.equal(el('selected-title').textContent, firstSample.title)

  el('branch').value = 'west'
  const copy = { ...firstSample, title: book.title, bookId: 'new-copy', libraryBranchId: 'west',
    copyReceipt: { status: 201, messages: [delivery], differences: [] } }
  expect('/demo/copies', {}, 201, { isbn: book.isbn, libraryBranchId: 'west' })
  load(copy)
  await submit('copy-form')
  assert.equal(el('selected-title').textContent, book.title)
  assert.equal(el('selected-branch').textContent, 'west')
  assert.equal(el('copy-messages').children[0].children[1].textContent, 'Event · ' + delivery.name)
  assert.equal(el('copy-comparison').textContent, '1 message matches the diagram')
  assert.match(el('hold-comparison').textContent, /Place a hold to compare/)

  el('patron-type').value = 'Researcher'
  expect('/demo/patrons', { patronId: 'p2' }, 201, { patronType: 'Researcher' })
  load({ ...copy, patronId: 'p2' })
  await submit('patron-form')
  assert.equal(el('selected-patron').textContent, 'p2')
  const row = { bookId: 'new-copy', patronId: 'p2', libraryBranchId: 'west', status: 'Active' }
  expect('/demo/sheet', { rows: [row] })
  await el('refresh').click()
  assert.deepEqual(el('sheet-rows').children[0].children.map(td => td.textContent), Object.values(row))
  assert.equal(el('live-events').children.length, 0)
  streams[0].record(delivery)
  assert.equal(el('live-events').children[0].children[1].textContent, 'Event · ' + delivery.name)
  assert.equal(pending.length, 0)
})

test('switching a backend clears old evidence and preserves mismatches and hosting errors', async () => {
  const { el, streams, expect, load, pending } = await page()
  streams[0].record(delivery)
  el('backend').value = 'dotnet'
  expect('/demo/sample', { reason: 'C# unavailable' }, 502)
  await el('backend').change()
  assert.equal(streams[0].closed, true)
  assert.equal(el('live-events').children.length, 0)
  assert.equal(el('hold').disabled, true)
  assert.equal(el('retry').hidden, false)
  assert.equal(el('status').textContent, 'C# unavailable')
  const different = { status: 201, messages: [delivery], differences: [{ position: 1, expected: 'call', recorded: 'event' }] }
  load({ ...firstSample, backend: 'C# / .NET', copyReceipt: different })
  await el('retry').click()
  assert.equal(streams[1].url, '/api/dotnet/demo/events')
  streams[0].record(delivery)
  assert.equal(el('live-events').children.length, 0)
  assert.match(el('copy-comparison').textContent, /Expected call, recorded event/)
  assert.equal(el('retry').hidden, true)
  streams[1].onerror()
  assert.match(el('stream-state').textContent, /Reconnecting/)
  expect('/demo/sheet', { reason: 'Sheet offline' }, 502)
  await el('refresh').click()
  assert.match(el('sheet-state').textContent, /Sheet offline/)
  assert.equal(pending.length, 0)
})
