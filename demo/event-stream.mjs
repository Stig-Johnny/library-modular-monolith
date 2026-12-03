// The SSE id belongs to the stream. Each recorded operation keeps its own G5 sequence numbers.
export function eventStream() {
  let nextId = 1
  const history = []
  const clients = new Map()
  return {
    publish(records) {
      for (const record of records) {
        const id = nextId++
        const frame = 'id: ' + id + '\ndata: ' + JSON.stringify(record) + '\n\n'
        history.push({ id, frame })
        if (history.length > 128) history.shift()
        for (const write of clients.keys()) if (!write(frame)) clients.delete(write)
      }
    },
    clear() { history.length = 0 },
    response(cursor) {
      if (clients.size >= 16) return { status: 429, body: JSON.stringify({ reason: 'Too many event streams' }) }
      return {
        subscribe(write, end) {
          if (!write(': connected\n\n')) return () => {}
          for (const { id, frame } of history) if (id > cursor && !write(frame)) return () => {}
          clients.set(write, end)
          return () => clients.delete(write)
        },
      }
    },
    close() {
      for (const end of clients.values()) end()
      clients.clear()
    },
  }
}

// Relay complete UTF-8 chunks from the selected host, retaining its event ids on reconnection.
export async function relayEvents(origin, cursor, connections) {
  if (connections.size >= 16) return { status: 429, body: JSON.stringify({ reason: 'Too many event streams' }) }
  const controller = new AbortController()
  let endStream
  const close = () => {
    if (controller.signal.aborted) return
    connections.delete(close)
    controller.abort()
    endStream?.()
  }
  connections.add(close)
  const deadline = setTimeout(close, 5000)
  try {
    const response = await fetch(origin + '/demo/events', {
      redirect: 'error', signal: controller.signal, headers: { 'last-event-id': String(cursor) },
    })
    if (!response.ok) {
      const body = await response.text()
      close()
      return { status: response.status, body }
    }
    if (!response.headers.get('content-type')?.startsWith('text/event-stream')) throw new Error('Invalid event stream')
    return {
      cancel: close,
      subscribe(write, end) {
        endStream = end
        async function forward() {
          const decoder = new TextDecoder()
          for await (const chunk of response.body) {
            if (!write(decoder.decode(chunk, { stream: true }))) break
          }
        }
        forward().catch(() => {}).finally(close)
        return close
      },
    }
  } catch {
    close()
    return { status: 502, body: JSON.stringify({ reason: 'The C# event stream is unavailable' }) }
  } finally { clearTimeout(deadline) }
}
