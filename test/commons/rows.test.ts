import assert from 'node:assert/strict'
import test from 'node:test'

import {
  readInteger,
  readNullableInteger,
  readNullableText,
  readText,
  RowShapeError,
  type Row,
} from '../../src/commons/index.ts'

function rejects(run: () => unknown): void {
  assert.throws(run, (error: unknown) => error instanceof RowShapeError)
}

test('readText accepts text and rejects every other value', () => {
  assert.equal(readText({ title: 'Dune' }, 'title'), 'Dune')
  rejects(() => readText({ title: 7 }, 'title'))
  rejects(() => readText({ title: 7n }, 'title'))
  rejects(() => readText({ title: null }, 'title'))
  rejects(() => readText({}, 'title'))
})

test('readNullableText accepts text and NULL and rejects every other value', () => {
  assert.equal(readNullableText({ title: 'Dune' }, 'title'), 'Dune')
  assert.equal(readNullableText({ title: null }, 'title'), null)
  rejects(() => readNullableText({ title: 7 }, 'title'))
  rejects(() => readNullableText({ title: 7n }, 'title'))
  rejects(() => readNullableText({}, 'title'))
})

test('readInteger accepts integers, converts safe bigints and rejects every other value', () => {
  assert.equal(readInteger({ version: 3 }, 'version'), 3)
  assert.equal(readInteger({ version: 3n }, 'version'), 3)
  rejects(() => readInteger({ version: '3' }, 'version'))
  rejects(() => readInteger({ version: null }, 'version'))
  rejects(() => readInteger({}, 'version'))
  rejects(() => readInteger({ version: 3.5 }, 'version'))
  rejects(() => readInteger({ version: 9007199254740993n }, 'version'))
})

test('readNullableInteger accepts integers and NULL and rejects every other value', () => {
  assert.equal(readNullableInteger({ till: 3 }, 'till'), 3)
  assert.equal(readNullableInteger({ till: 3n }, 'till'), 3)
  assert.equal(readNullableInteger({ till: null }, 'till'), null)
  rejects(() => readNullableInteger({ till: '3' }, 'till'))
  rejects(() => readNullableInteger({}, 'till'))
  rejects(() => readNullableInteger({ till: 3.5 }, 'till'))
  rejects(() => readNullableInteger({ till: 9007199254740993n }, 'till'))
})

test('RowShapeError names the column and what was found', () => {
  const row: Row = { title: null }
  assert.throws(
    () => readText(row, 'title'),
    (error: unknown) => {
      if (!(error instanceof RowShapeError)) return false
      return error.message.includes('title') && error.message.includes('NULL')
    },
  )
})
