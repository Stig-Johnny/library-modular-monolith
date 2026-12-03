import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http'
import type {
  HttpListener,
  HttpRequest,
  HttpResponse,
} from '../../../commons/index.ts'

type RequestHandler = (request: HttpRequest) => HttpResponse | Promise<HttpResponse>

const MAXIMUM_REQUEST_BODY = 65_536
const BODY_TOO_LARGE = JSON.stringify({ reason: 'request body too large' })
const INTERNAL_ERROR = JSON.stringify({ reason: 'internal error' })

function respond(
  response: ServerResponse,
  status: number,
  body: string,
  contentType = 'application/json',
): void {
  const headers: Record<string, string> =
    body === '' ? {} : { 'content-type': contentType }
  headers['cache-control'] = 'no-store'
  headers['x-content-type-options'] = 'nosniff'
  headers['x-frame-options'] = 'DENY'
  response.writeHead(status, headers)
  response.end(body)
}

function pathOf(url: string): string {
  const queryStart = url.indexOf('?')
  return queryStart === -1 ? url : url.slice(0, queryStart)
}

function handleRequest(
  handle: RequestHandler,
  request: IncomingMessage,
  response: ServerResponse,
): void {
  const method = request.method
  const url = request.url
  let finished = false
  const finish = (status: number, body: string, contentType?: string): void => {
    if (finished) return
    finished = true
    respond(response, status, body, contentType)
  }
  if (method === undefined || url === undefined) {
    finish(400, JSON.stringify({ reason: 'malformed request' }))
    return
  }

  request.setEncoding('utf8')
  let body = ''
  let bytes = 0
  let tooLarge = false
  request.on('data', (chunk) => {
    if (tooLarge) return
    bytes += Buffer.byteLength(chunk, 'utf8')
    if (bytes > MAXIMUM_REQUEST_BODY) {
      tooLarge = true
      body = ''
      return
    }
    body += chunk
  })
  request.on('error', () => finish(500, INTERNAL_ERROR))
  request.on('end', async () => {
    if (tooLarge) {
      finish(413, BODY_TOO_LARGE)
      return
    }
    const httpRequest: HttpRequest = {
      host: request.headers.host,
      origin: request.headers.origin,
      method,
      path: pathOf(url),
      body,
    }
    let result: HttpResponse
    try {
      result = await handle(httpRequest)
    } catch {
      result = { status: 500, body: INTERNAL_ERROR }
    }
    finish(result.status, result.body, result.contentType)
  })
}

export function serveHttp(
  handle: RequestHandler,
  options: { host: string; port: number },
): Promise<HttpListener> {
  const server = createServer((request, response) => {
    handleRequest(handle, request, response)
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.port, options.host, () => {
      const address = server.address()
      if (address === null || typeof address === 'string') {
        reject(new Error('server address has no port'))
        return
      }
      resolve({
        port: address.port,
        close() {
          return new Promise<void>((closed, failed) => {
            server.close((error) => {
              if (error === undefined) closed()
              else failed(error)
            })
          })
        },
      })
    })
  })
}
