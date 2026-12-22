import type http from 'http'
import type { ErrorHandler, ErrorLogger, RetryError } from './Errors'
import { type ApiConfig } from './ApiConfig'

export interface RawResponse<Body = unknown> {
  req: { method: string }
  status: number
  statusCode: number
  headers: http.IncomingHttpHeaders
  text?: string
  body: Body
}

export interface Request<Response, ErrorData> {
  path: string
  query?: object | string
  headers?: Record<string, string>
  responseType?: string
  retries?: number
  timeout?: ApiConfig['timeout']
  raw?: boolean
  errorHandler?: ErrorHandler<Response, ErrorData>
  retryHandler?: (retry?: boolean) => (err?: RetryError, res?: RawResponse) => boolean | undefined
}

type JsonBody = {
  data?: Record<string, unknown> | string | Array<unknown> | undefined
  multipartData?: never
  files?: never
}

type MultipartBody =
  | {
      data?: never
      multipartData: object | string[]
      files: { [key: string]: { buffer: Buffer; originalname: string } }
    }
  | {
      data?: never
      multipartData?: never
      files: { [key: string]: { buffer: Buffer; originalname: string } }
    }
  | {
      data?: never
      multipartData: object | string[]
      files?: never
    }

export type RequestWithBody<Response, ErrorData> = Request<Response, ErrorData> & { retry?: boolean } & (
    JsonBody | MultipartBody
  )

export interface StreamRequest<ErrorData> {
  path: string
  headers?: Record<string, string>
  errorLogger?: ErrorLogger<ErrorData>
  timeout?: ApiConfig['timeout']
}

export interface CallContext {
  token: string | undefined
  agent: http.Agent
}

export interface Call<Response = unknown> {
  (callContex: CallContext): Promise<Response>
}
