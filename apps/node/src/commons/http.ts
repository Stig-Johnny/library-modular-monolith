// The HTTP boundary's declared shape, shared by the web adapter and the composition root. No
// built-in here: only patronprofile/web may import node:http (layers.md, G2).
export type HttpRequest = {
  host?: string | undefined
  origin?: string | undefined
  lastEventId?: string | undefined
  method: string
  path: string
  body: string
}

export type HttpResponse = {
  contentType?: string
  status: number
  body: string
}

export type HttpHandler = (request: HttpRequest) => HttpResponse

export type HttpListener = {
  port: number
  close(): Promise<void>
}
