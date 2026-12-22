import type { RawResponse } from './Request'

/**
 * An error that may be safe to log as it omits sensitive request headers
 */
export class SanitisedError<ErrorData = unknown> extends Error {
  text?: string

  responseStatus?: number

  code?: string

  errno?: string | number

  headers?: RawResponse['headers']

  data?: ErrorData
}

export interface UnsanitisedError extends RetryError {
  response?: RawResponse
}

export interface ErrorHandler<Response, ErrorData> {
  (path: string, method: string, error: SanitisedError<ErrorData>): Response
}

export interface ErrorLogger<ErrorData> {
  (path: string, method: string, error: SanitisedError<ErrorData>): void
}

export interface RetryError extends Error {
  code?: string
  errno?: string | number
  timeout?: number
}
