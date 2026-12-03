export const json = (value, status = 200) => ({ status, body: JSON.stringify(value) })
const fields = {
  '/demo/books': ['isbn', 'title', 'author'],
  '/demo/copies': ['isbn', 'libraryBranchId'],
  '/demo/patrons': ['patronType'],
}

export function libraryAction(sample, path, body, record) {
  if (!Object.hasOwn(fields, path)) return undefined
  let input
  try { input = JSON.parse(body) } catch { /* reported below */ }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return json({ reason: 'body must be a JSON object' }, 400)
  const allowed = fields[path]
  for (const key of Object.keys(input)) if (!allowed.includes(key)) return json({ reason: 'unknown field: ' + key }, 400)
  for (const key of allowed) if (typeof input[key] !== 'string' || !input[key].trim()) return json({ reason: key + ' must be a nonempty string' }, 400)
  const { catalogue, lending } = sample.library
  if (path === '/demo/books') {
    if (sample.titles.has(input.isbn)) return json({ reason: 'ISBN already exists' }, 409)
    const { result } = record('add-book', () => catalogue.addBook(input))
    if (!result.ok) return json({ reason: result.error.message }, 400)
    sample.titles.set(result.value.isbn, result.value.title)
    return json({ isbn: result.value.isbn, title: result.value.title }, 201)
  }
  if (path === '/demo/copies') {
    const { result, messages } = record('add-book-instance', () => catalogue.addBookInstance({ ...input, bookType: 'Circulating' }))
    if (!result.ok) return result.error.kind === 'unknown-isbn' ? json({ reason: 'Unknown ISBN' }, 404) : json({ reason: result.error.message }, 400)
    sample.bookId = result.value.id
    sample.libraryBranchId = result.value.libraryBranchId
    sample.title = sample.titles.get(result.value.isbn)
    sample.receipt = null
    sample.copyReceipt = { status: 201, messages }
    return json({ bookId: sample.bookId, libraryBranchId: sample.libraryBranchId }, 201)
  }
  if (!['Regular', 'Researcher'].includes(input.patronType)) return json({ reason: 'patron type must be Regular or Researcher' }, 400)
  const { result } = record('create-patron', () => lending.createPatron(input))
  sample.patronId = result.patronId
  sample.receipt = null
  return json({ patronId: sample.patronId }, 201)
}
