import { SanitisedError, type UnsanitisedError } from '../types/Errors'

/**
 * Converts a transport error into a simpler Error object,
 * omitting request information (e.g. sensitive request headers)
 */
export default function sanitiseError<ErrorData = unknown>(error: UnsanitisedError): SanitisedError<ErrorData> {
  const e = new SanitisedError<ErrorData>()
  e.message = error.message
  e.stack = error.stack
  e.code = error.code
  e.errno = error.errno

  if (error.response) {
    e.text = error.response.text
    e.responseStatus = error.response.status
    e.headers = error.response.headers
    e.data = error.response.body as ErrorData
  }

  return e
}
