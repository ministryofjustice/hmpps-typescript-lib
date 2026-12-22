import http from 'node:http'
import https from 'node:https'
import { Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createUnzip } from 'node:zlib'
import FormData from 'form-data'
import qs from 'qs'
import type { ApiConfig } from './types/ApiConfig'
import type { RawResponse, RequestWithBody } from './types/Request'

const formType = 'application/x-www-form-urlencoded'
const maxResponseBytes = 200_000_000
const encode = (value: object) => qs.stringify(value, { indices: false, strictNullHandling: true })

type Options = Pick<
  RequestWithBody<unknown, unknown>,
  'path' | 'query' | 'headers' | 'responseType' | 'timeout' | 'data' | 'files' | 'multipartData'
>

function requestBody({ data, files, multipartData }: Options, headers: Headers) {
  if (files || multipartData) {
    const form = new FormData()
    for (const [key, value] of Object.entries(multipartData ?? {})) {
      for (const item of Array.isArray(value) ? value : [value]) form.append(key, String(item))
    }
    for (const [key, file] of Object.entries(files ?? {})) {
      form.append(key, file.buffer, file.originalname.replaceAll("'", ''))
    }
    headers.set('content-type', form.getHeaders()['content-type'])
    headers.set('content-length', String(form.getLengthSync()))
    return form
  }
  if (data === undefined) return undefined
  if (!headers.has('content-type'))
    headers.set('content-type', typeof data === 'string' ? formType : 'application/json')
  if (typeof data === 'string') return data
  return headers.get('content-type')?.startsWith(formType) ? encode(data) : JSON.stringify(data)
}

async function readBody(response: http.IncomingMessage) {
  const chunks: Buffer[] = []
  let bytes = 0
  const sink = new Writable({
    write(chunk: Buffer, _encoding, done) {
      bytes += chunk.length
      if (bytes > maxResponseBytes) return done(new Error('Maximum response size exceeded'))
      chunks.push(chunk)
      return done()
    },
  })
  const encoding = response.headers['content-encoding']
  if (response.statusCode !== 204 && (encoding === 'gzip' || encoding === 'deflate')) {
    await pipeline(response, createUnzip(), sink)
  } else {
    await pipeline(response, sink)
  }
  return Buffer.concat(chunks, bytes)
}

async function readResponse(res: http.IncomingMessage, method: string, binary: boolean): Promise<RawResponse> {
  const { headers, statusCode: status = 0 } = res
  const info = { req: { method }, headers, statusCode: status, status }
  const type = (headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
  if (type.startsWith('multipart/')) {
    res.destroy()
    throw Object.assign(new Error('Unexpected multipart response'), { response: { ...info, body: undefined } })
  }
  const bytes = await readBody(res)
  if (binary) return { ...info, body: bytes }
  if (type === formType) {
    const text = bytes.toString()
    return { ...info, text, body: qs.parse(text) }
  }
  if (type === 'application/json' || type.endsWith('+json')) {
    const text = bytes.toString()
    try {
      return { ...info, text, body: text.trim() ? JSON.parse(text) : {} }
    } catch {
      // Do not include fragments of the response in JSON syntax errors.
      throw Object.assign(new Error('Invalid JSON response'), { response: { ...info, body: undefined } })
    }
  }
  if (type.startsWith('text/')) return { ...info, text: bytes.toString(), body: {} }
  return { ...info, body: bytes }
}

export default function send(
  config: ApiConfig,
  agent: http.Agent,
  method: string,
  options: Options,
  token?: string,
): Promise<RawResponse> {
  const { path, timeout = config.timeout, query, responseType } = options
  const url = new URL(config.url + path)
  if (url.origin !== new URL(config.url).origin) throw new Error('Request path changed the API origin')
  const params = typeof query === 'string' ? query : query && encode(query)
  if (params) url.search += url.search ? `&${params}` : params
  const headers = new Headers(options.headers)
  if (!headers.has('accept-encoding')) headers.set('accept-encoding', 'gzip, deflate')
  if (token) headers.set('authorization', `Bearer ${token}`)
  const body = requestBody(options, headers)
  const transport = url.protocol === 'https:' ? https : http
  const req = transport.request(url, { agent, method, headers: Object.fromEntries(headers) })
  let firstByte: NodeJS.Timeout | undefined
  let deadline: NodeJS.Timeout | undefined
  return new Promise<RawResponse>((resolve, reject) => {
    const abort = (message: string, duration: number) => {
      const error = Object.assign(new Error(`${message} of ${duration}ms exceeded`), {
        code: 'ECONNABORTED',
        errno: 'ETIMEDOUT',
        timeout: duration,
      })
      reject(error)
      req.destroy()
    }
    if (timeout.response) firstByte = setTimeout(abort, timeout.response, 'Response timeout', timeout.response)
    if (timeout.deadline) deadline = setTimeout(abort, timeout.deadline, 'Timeout', timeout.deadline)
    req.once('error', reject)
    req.once('response', res => {
      clearTimeout(firstByte)
      readResponse(res, method, Boolean(responseType)).then(resolve, reject)
    })
    if (body instanceof FormData) {
      body.once('error', error => req.destroy(error))
      body.pipe(req)
    } else {
      req.end(body)
    }
  }).finally(() => {
    clearTimeout(firstByte)
    clearTimeout(deadline)
  })
}
