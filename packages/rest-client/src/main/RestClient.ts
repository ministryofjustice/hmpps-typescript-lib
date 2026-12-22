import http from 'node:http'
import { Readable } from 'node:stream'
import { HttpAgent, HttpsAgent } from 'agentkeepalive'
import type Logger from 'bunyan'
import sanitiseError from './helpers/sanitiseError'
import { ApiConfig } from './types/ApiConfig'
import { AuthOptions, TokenType } from './types/AuthOptions'
import { Call, RawResponse, Request, RequestWithBody, StreamRequest } from './types/Request'
import { AuthenticationClient } from './types/AuthenticationClient'
import { RetryError, SanitisedError, UnsanitisedError } from './types/Errors'
import { getProxyEnv } from './proxySupport'
import send from './transport'

const retryableErrors = new Set([
  'ETIMEDOUT',
  'ECONNRESET',
  'EADDRINUSE',
  'ECONNREFUSED',
  'EPIPE',
  'ENOTFOUND',
  'ENETUNREACH',
  'EAI_AGAIN',
])
const retryableStatuses = new Set([408, 413, 429, 500, 502, 503, 504, 521, 522, 524])

/**
 * Base class for REST API clients.
 */
export default class RestClient {
  private readonly agent: http.Agent

  constructor(
    protected readonly name: string,
    protected readonly config: ApiConfig,
    protected readonly logger: Logger | Console,
    private readonly authenticationClient?: AuthenticationClient,
  ) {
    this.agent = this.createAgent(config)
  }

  protected createAgent(config: ApiConfig): http.Agent {
    const proxyEnv = getProxyEnv(config)
    return config.url.startsWith('https')
      ? new HttpsAgent({ ...config.agent, proxyEnv })
      : new HttpAgent({ ...config.agent, proxyEnv })
  }

  protected handleError<Response, ErrorData>(path: string, method: string, error: SanitisedError<ErrorData>): Response {
    this.logError(path, method, error)
    throw error
  }

  protected logError<ErrorData>(path: string, method: string, error: SanitisedError<ErrorData>) {
    const { code, responseStatus } = error
    this.logger.warn({ code, responseStatus }, `Error calling ${this.name}, path: '${path}', verb: '${method}'`)
  }

  private handleRetry(retry = true) {
    return (error?: RetryError, res?: RawResponse) => {
      if (!retry) return false
      if (res && retryableStatuses.has(res.status)) {
        this.logger.warn(`Retry handler found API error with status code ${res.status}`)
        return true
      }
      if (error?.code && (retryableErrors.has(error.code) || (error.timeout && error.code === 'ECONNABORTED'))) {
        this.logger.warn(`Retry handler found API error with ${error.code}`)
        return true
      }
      return false
    }
  }

  private async request<Response, ErrorData>(
    method: 'GET' | 'DELETE' | 'POST' | 'PUT' | 'PATCH',
    options: RequestWithBody<Response, ErrorData>,
    authOptions?: AuthOptions | string,
  ): Promise<Response> {
    const { path, raw, retries = 2, retryHandler, errorHandler = this.handleError } = options
    this.logger.debug(`${this.name} ${method}: ${path}`)
    const token = await this.resolveToken(authOptions)
    const retry = method === 'GET' || method === 'DELETE' || options.retry === true
    const customRetry = retryHandler?.call(this, retry)
    const defaultRetry = this.handleRetry(retry)

    for (let attempt = 0; ; attempt += 1) {
      try {
        // Each attempt needs a fresh request, including its multipart stream and timers.
        // eslint-disable-next-line no-await-in-loop
        const result = await send(this.config, this.agent, method, options, token)
        if (result.status >= 200 && result.status < 300) return (raw ? result : result.body) as Response
        throw Object.assign(new Error(http.STATUS_CODES[result.status] ?? `HTTP ${result.status}`), {
          response: result,
        })
      } catch (error) {
        const failure = error as UnsanitisedError
        const { response } = failure
        const networkError = response ? undefined : failure
        const retryRequest =
          attempt < retries && (customRetry?.(networkError, response) ?? defaultRetry(networkError, response))
        if (!retryRequest) {
          return errorHandler.call(this, path, method, sanitiseError<ErrorData>(failure))
        }
      }
    }
  }

  async get<Response = unknown, ErrorData = unknown>(
    request: Request<Response, ErrorData>,
    authOptions?: AuthOptions | string,
  ): Promise<Response> {
    return this.request('GET', request, authOptions)
  }

  async patch<Response = unknown, ErrorData = unknown>(
    request: RequestWithBody<Response, ErrorData>,
    authOptions?: AuthOptions | string,
  ): Promise<Response> {
    return this.request('PATCH', request, authOptions)
  }

  async post<Response = unknown, ErrorData = unknown>(
    request: RequestWithBody<Response, ErrorData>,
    authOptions?: AuthOptions | string,
  ): Promise<Response> {
    return this.request('POST', request, authOptions)
  }

  async put<Response = unknown, ErrorData = unknown>(
    request: RequestWithBody<Response, ErrorData>,
    authOptions?: AuthOptions | string,
  ): Promise<Response> {
    return this.request('PUT', request, authOptions)
  }

  async delete<Response = unknown, ErrorData = unknown>(
    request: Request<Response, ErrorData>,
    authOptions?: AuthOptions | string,
  ): Promise<Response> {
    return this.request('DELETE', request, authOptions)
  }

  async stream<ErrorData = unknown>(
    { errorLogger = this.logError, ...request }: StreamRequest<ErrorData>,
    authOptions?: AuthOptions | string,
  ): Promise<Readable> {
    const body = await this.get<Buffer, ErrorData>(
      {
        ...request,
        responseType: 'buffer',
        errorHandler: (path, method, error) => {
          errorLogger.call(this, path, method, error)
          throw error
        },
      },
      authOptions,
    )
    return Readable.from(body)
  }

  /** Use the client's token and keepalive agent for a bespoke request. */
  async makeRestClientCall<Response = unknown>(
    authOptions: AuthOptions | string,
    call: Call<Response>,
  ): Promise<Response> {
    const token = await this.resolveToken(authOptions)
    return call({ token, agent: this.agent })
  }

  private async resolveToken(authOptions?: AuthOptions | string): Promise<string | undefined> {
    if (!authOptions) {
      return undefined
    }

    if (typeof authOptions === 'string') {
      return authOptions
    }

    const { tokenType, user } = authOptions

    if (tokenType === TokenType.SYSTEM_TOKEN) {
      if (!this.authenticationClient) {
        throw new Error('No authentication client provided for system tokens')
      }

      return this.authenticationClient.getToken(user.username)
    }

    if (!user.token) {
      throw new Error('No user token provided for user-token call')
    }

    return user.token
  }
}
