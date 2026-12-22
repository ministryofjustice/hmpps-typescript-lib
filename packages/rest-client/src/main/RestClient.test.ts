import nock from 'nock'
import type express from 'express'
import http from 'node:http'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { json } from 'node:stream/consumers'
import { gzipSync } from 'node:zlib'
import { PassThrough } from 'stream'
import { NotFound } from 'http-errors'
import RestClient from './RestClient'
import { AgentConfig, type ApiConfig } from './types/ApiConfig'
import { AuthOptions, TokenType } from './types/AuthOptions'
import { SanitisedError } from './types/Errors'
import type { RawResponse } from './types/Request'

const baseApiConfig: ApiConfig = {
  url: 'http://localhost:8080/api',
  timeout: {
    response: 200,
    deadline: 200,
  },
  agent: new AgentConfig(200),
}

class TestRestClient extends RestClient {
  constructor(config: ApiConfig = baseApiConfig) {
    super('api-name', config, console, {
      getToken: jest.fn().mockResolvedValue('some_system_jwt'),
    })
  }
}

const restClient = new TestRestClient()

const systemAuthOptions: AuthOptions = {
  tokenType: TokenType.SYSTEM_TOKEN,
  user: {
    username: 'guilty-spark',
  },
}

const userAuthOptions: AuthOptions = {
  tokenType: TokenType.USER_TOKEN,
  user: {
    token: 'some_user_jwt',
  },
}

/**
 * Helper for reading a stream’s contents into a string
 */
async function readAll(stream: NodeJS.ReadableStream): Promise<string> {
  let data = ''
  for await (const chunk of stream) {
    data += chunk
  }
  return data
}

describe('RestClient', () => {
  const getInternalAgent = (client: RestClient) => (client as unknown as { agent?: unknown }).agent

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('passes proxy settings through to the underlying keepalive agent', () => {
    const proxyEnv = {
      HTTPS_PROXY: 'http://envoy.local:3128',
      NO_PROXY: 'localhost,127.0.0.1',
    }
    const client = new TestRestClient({
      ...baseApiConfig,
      agent: {
        timeout: 6543,
        proxyEnv,
      },
    })

    expect(
      (getInternalAgent(client) as { options: { proxyEnv?: typeof proxyEnv; timeout?: number } }).options,
    ).toMatchObject({ timeout: 6543, proxyEnv })
  })

  describe.each(['get', 'patch', 'post', 'put', 'delete'] as const)('%s', method => {
    afterEach(() => {
      nock.cleanAll()
    })

    it('should return response body using system token', async () => {
      nock('http://localhost:8080', {
        reqheaders: { authorization: 'Bearer some_system_jwt' },
      })
        [method]('/api/test')
        .reply(200, { success: true })

      const result = await restClient[method](
        {
          path: '/test',
        },
        systemAuthOptions,
      )

      expect(nock.isDone()).toBe(true)
      expect(result).toStrictEqual({ success: true })
    })

    it('should return raw response when requested', async () => {
      nock('http://localhost:8080', {
        reqheaders: { authorization: 'Bearer some_system_jwt' },
      })
        [method]('/api/test')
        .reply(200, { success: true })

      const result = await restClient[method](
        {
          path: '/test',
          headers: { header1: 'headerValue1' },
          raw: true,
        },
        systemAuthOptions,
      )

      expect(nock.isDone()).toBe(true)
      expect(result).toMatchObject({
        req: { method: method.toUpperCase() },
        status: 200,
        text: '{"success":true}',
      })
    })

    it('should support a custom timeout when provided', async () => {
      nock('http://localhost:8080', {
        reqheaders: { authorization: 'Bearer some_system_jwt' },
      })
        [method]('/api/test')
        .delay(250)
        .reply(200, { success: true })

      const result = await restClient[method](
        {
          path: '/test',
          timeout: {
            response: 300,
            deadline: 350,
          },
        },
        systemAuthOptions,
      )

      expect(nock.isDone()).toBe(true)
      expect(result).toStrictEqual({ success: true })
    })

    it('should support custom error handling when provided', async () => {
      nock('http://localhost:8080', {
        reqheaders: { authorization: 'Bearer some_system_jwt' },
      })
        [method]('/api/test')
        .reply(404, { message: 'some not found message' })

      const result = await restClient[method](
        {
          path: '/test',
          headers: { header1: 'headerValue1' },
          raw: true,
          errorHandler: <RESPONSE, ERROR>(path: string, verb: string, error: SanitisedError<ERROR>) => {
            if (error.responseStatus === 404) {
              return error.data as RESPONSE
            }
            throw error
          },
        },
        systemAuthOptions,
      )

      expect(nock.isDone()).toBe(true)
      expect(result).toMatchObject({
        message: 'some not found message',
      })
    })

    it('can coerce 404s to null', async () => {
      nock('http://localhost:8080', {
        reqheaders: { authorization: 'Bearer some_system_jwt' },
      })
        [method]('/api/test')
        .reply(404, { message: 'some not found message' })

      const response: string | null = await restClient[method]<string | null>(
        {
          path: '/test',
          headers: { header1: 'headerValue1' },
          raw: true,
          errorHandler: <ERROR>(path: string, verb: string, error: SanitisedError<ERROR>) => {
            if (error.responseStatus === 404) {
              return null
            }
            throw error
          },
        },
        systemAuthOptions,
      )

      expect(response).toStrictEqual(null)

      expect(nock.isDone()).toBe(true)
    })

    it('can propagate api response status when desired', async () => {
      nock('http://localhost:8080', {
        reqheaders: { authorization: 'Bearer some_system_jwt' },
      })
        [method]('/api/test')
        .reply(404, { message: 'some not found message' })

      const call = restClient[method](
        {
          path: '/test',
          headers: { header1: 'headerValue1' },
          raw: true,
          errorHandler: <ERROR>(path: string, verb: string, error: SanitisedError<ERROR>) => {
            if (error.responseStatus === 404) {
              const notFound = NotFound(`Resource not found on '${verb.toLowerCase()}: ${path}'`)
              notFound.cause = error
              throw notFound
            }
            throw error
          },
        },
        systemAuthOptions,
      )

      await expect(() => call).rejects.toStrictEqual(
        expect.objectContaining({
          message: `Resource not found on '${method.toLowerCase()}: /test'`,
          status: 404,
          cause: expect.any(Error),
        }),
      )

      expect(nock.isDone()).toBe(true)
    })

    if (method === 'get' || method === 'delete') {
      it('should retry by default', async () => {
        nock('http://localhost:8080', {
          reqheaders: { authorization: 'Bearer some_system_jwt' },
        })
          [method]('/api/test')
          .reply(500)
          [method]('/api/test')
          .reply(500)
          [method]('/api/test')
          .reply(500)

        await expect(
          restClient[method](
            {
              path: '/test',
              headers: { header1: 'headerValue1' },
            },
            systemAuthOptions,
          ),
        ).rejects.toThrow('Internal Server Error')

        expect(nock.isDone()).toBe(true)
      })

      it('should accept custom retry handler', async () => {
        nock('http://localhost:8080', {
          reqheaders: { authorization: 'Bearer some_system_jwt' },
        })
          [method]('/api/test')
          .reply(500)
          [method]('/api/test')
          .reply(404)

        await expect(
          restClient[method](
            {
              path: '/test',
              headers: { header1: 'headerValue1' },
              retryHandler: () => (err, res) => {
                if (err) return true
                if (res?.statusCode) {
                  return res.statusCode >= 500
                }
                return undefined
              },
            },
            systemAuthOptions,
          ),
        ).rejects.toThrow('Not Found')

        expect(nock.isDone()).toBe(true)
      })
    } else {
      it('should not retry by default', async () => {
        nock('http://localhost:8080', {
          reqheaders: { authorization: 'Bearer some_system_jwt' },
        })
          [method]('/api/test')
          .reply(500)

        await expect(
          restClient[method](
            {
              path: '/test',
              headers: { header1: 'headerValue1' },
            },
            systemAuthOptions,
          ),
        ).rejects.toThrow('Internal Server Error')

        expect(nock.isDone()).toBe(true)
      })

      it('should retry if configured to do so', async () => {
        nock('http://localhost:8080', {
          reqheaders: { authorization: 'Bearer some_system_jwt' },
        })
          [method]('/api/test')
          .reply(500)
          [method]('/api/test')
          .reply(500)
          [method]('/api/test')
          .reply(500)

        await expect(
          restClient[method](
            {
              path: '/test',
              headers: { header1: 'headerValue1' },
              retry: true,
            },
            systemAuthOptions,
          ),
        ).rejects.toThrow('Internal Server Error')

        expect(nock.isDone()).toBe(true)
      })
    }

    it('retries on retryable network error code (ECONNRESET)', async () => {
      nock('http://localhost:8080', {
        reqheaders: { authorization: 'Bearer some_system_jwt' },
      })
        [method]('/api/test')
        .delay(300)
        .reply(200, {})
        [method]('/api/test')
        .delay(300)
        .reply(200, {})
        [method]('/api/test')
        .delay(300)
        .reply(200, {})

      await expect(
        restClient[method](
          {
            path: '/test',
            headers: { header1: 'headerValue1' },
            retry: method !== 'get' && method !== 'delete',
          },
          systemAuthOptions,
        ),
      ).rejects.toThrow()

      expect(nock.isDone()).toBe(true)
    })

    it('should NOT retry on non-retryable status codes', async () => {
      nock('http://localhost:8080', {
        reqheaders: { authorization: 'Bearer some_system_jwt' },
      })
        [method]('/api/test')
        .reply(401, { message: 'Unauthorized' })

      await expect(
        restClient[method](
          {
            path: '/test',
            headers: { header1: 'headerValue1' },
            retry: true,
          },
          systemAuthOptions,
        ),
      ).rejects.toThrow('Unauthorized')

      expect(nock.isDone()).toBe(true)
    })

    it('should retry on retryable status codes', async () => {
      nock('http://localhost:8080', {
        reqheaders: { authorization: 'Bearer some_system_jwt' },
      })
        [method]('/api/test')
        .reply(502)
        [method]('/api/test')
        .reply(502)
        [method]('/api/test')
        .reply(200, { success: true })

      const result = await restClient[method](
        {
          path: '/test',
          headers: { header1: 'headerValue1' },
          retry: true,
        },
        systemAuthOptions,
      )

      expect(result).toStrictEqual({ success: true })
      expect(nock.isDone()).toBe(true)
    })

    it('can recover through retries', async () => {
      nock('http://localhost:8080', {
        reqheaders: { authorization: 'Bearer some_system_jwt' },
      })
        [method]('/api/test')
        .reply(500)
        [method]('/api/test')
        .reply(500)
        [method]('/api/test')
        .reply(200, { success: true })

      const result = await restClient[method](
        {
          path: '/test',
          headers: { header1: 'headerValue1' },
          retry: true,
        },
        systemAuthOptions,
      )

      expect(result).toStrictEqual({ success: true })
      expect(nock.isDone()).toBe(true)
    })

    it("should use the user's token if configured to do so", async () => {
      nock('http://localhost:8080', {
        reqheaders: { authorization: 'Bearer some_user_jwt' },
      })
        [method]('/api/test')
        .reply(200, { success: true })

      const result = await restClient[method](
        {
          path: '/test',
        },
        userAuthOptions,
      )

      expect(nock.isDone()).toBe(true)
      expect(result).toStrictEqual({ success: true })
    })

    it('should call endpoint without a token if authOptions is undefined', async () => {
      nock('http://localhost:8080')
        .matchHeader('authorization', val => val === undefined)
        [method]('/api/test')
        .reply(200, { success: true })

      const result = await restClient[method](
        {
          path: '/test',
        },
        undefined, // no auth
      )

      expect(nock.isDone()).toBe(true)
      expect(result).toStrictEqual({ success: true })
    })

    it('should call endpoint with raw token if authOptions is a JWT string', async () => {
      nock('http://localhost:8080', {
        reqheaders: { authorization: 'Bearer raw_jwt_string' },
      })
        [method]('/api/test')
        .reply(200, { success: true })

      const result = await restClient[method](
        {
          path: '/test',
        },
        'raw_jwt_string', // pass raw string directly
      )

      expect(nock.isDone()).toBe(true)
      expect(result).toStrictEqual({ success: true })
    })
  })

  describe.each(['patch', 'post', 'put'] as const)('%s request with body', method => {
    afterEach(() => {
      nock.cleanAll()
    })

    it('should handle json request body', async () => {
      let interceptedRequestBody: unknown

      nock('http://localhost:8080', {
        reqheaders: { authorization: 'Bearer some_system_jwt' },
      })
        [method]('/api/test', body => {
          interceptedRequestBody = body
          return true
        })
        .reply(200, { success: true })

      const result = await restClient[method](
        {
          path: '/test',
          data: { test: 'data' },
        },
        systemAuthOptions,
      )

      expect(nock.isDone()).toBe(true)
      expect(result).toStrictEqual({ success: true })
      expect(interceptedRequestBody).toStrictEqual({ test: 'data' })
    })

    it('should handle multipart request body', async () => {
      let interceptedRequestBody: unknown

      nock('http://localhost:8080', {
        reqheaders: { authorization: 'Bearer some_system_jwt' },
      })
        [method]('/api/test', body => {
          interceptedRequestBody = body
          return true
        })
        .reply(200, { success: true })

      const result = await restClient[method](
        {
          path: '/test',
          multipartData: { test: 'data' },
          files: { sample: { originalname: 'sample.txt', buffer: Buffer.from('Lorem ipsum', 'utf8') } },
        },
        systemAuthOptions,
      )

      expect(nock.isDone()).toBe(true)
      expect(result).toStrictEqual({ success: true })
      expect(interceptedRequestBody).toMatch(/Content-Disposition: form-data; name="test"\s+data/)
      expect(interceptedRequestBody).toMatch(
        /Content-Disposition: form-data; name="sample"; filename="sample.txt"\s+Content-Type: text\/plain\s+Lorem ipsum/,
      )
    })
  })

  describe('HTTP transport', () => {
    afterEach(() => {
      nock.cleanAll()
    })

    it('surfaces redirects as HTTP errors without following them', async () => {
      const target = nock('https://other.test').get('/next').reply(200, {})
      nock(baseApiConfig.url).get('/start').reply(302, '', { Location: 'https://other.test/next' })
      await expect(restClient.get({ path: '/start' }, systemAuthOptions)).rejects.toMatchObject({ responseStatus: 302 })
      expect(target.isDone()).toBe(false)
    })

    it('does not parse multipart responses', async () => {
      nock(baseApiConfig.url).get('/unexpected').reply(200, '', { 'Content-Type': 'Multipart/Mixed; boundary=test' })
      await expect(restClient.get({ path: '/unexpected' })).rejects.toThrow('Unexpected multipart response')
    })

    it('preserves existing query parameters, repeated keys, and JSON suffixes on compressed responses', async () => {
      nock(baseApiConfig.url)
        .get('/items?language=en-GB&id=1&id=2')
        .reply(200, gzipSync('{"count":2}'), { 'Content-Type': 'application/vnd.api+json', 'Content-Encoding': 'gzip' })
      await expect(restClient.get({ path: '/items?language=en-GB', query: { id: [1, 2] } })).resolves.toEqual({
        count: 2,
      })
    })

    it('keeps bytes and headers intact for a raw download', async () => {
      const data = Buffer.from([0, 255, 128])
      nock(baseApiConfig.url).get('/image').reply(200, data, { 'Content-Type': 'image/png' })
      const result = await restClient.get<RawResponse<Buffer>>({ path: '/image', raw: true, responseType: 'blob' })
      expect(result.body).toEqual(data)
      expect(result.headers['content-type']).toBe('image/png')
    })

    it('applies the deadline even after receiving headers', async () => {
      const server = http.createServer((_req, res) => res.write('partial'))
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      try {
        const { port } = server.address() as AddressInfo
        const client = new TestRestClient({
          ...baseApiConfig,
          url: `http://127.0.0.1:${port}`,
          agent: new AgentConfig(),
        })
        await expect(
          client.get({ path: '/slow', retries: 0, timeout: { response: 300, deadline: 500 } }),
        ).rejects.toMatchObject({ code: 'ECONNABORTED', message: 'Timeout of 500ms exceeded' })
      } finally {
        server.closeAllConnections()
        server.close()
      }
    })

    it('sends a form-encoded grant as a string and accepts an empty JSON response', async () => {
      nock('https://auth.test', { reqheaders: { 'content-type': 'application/x-www-form-urlencoded' } })
        .post('/auth/token', 'grant_type=client_credentials')
        .reply(204, '', { 'Content-Type': 'application/json' })
      const client = new TestRestClient({ ...baseApiConfig, url: 'https://auth.test/auth' })
      await expect(client.post({ path: '/token', data: 'grant_type=client_credentials' })).resolves.toEqual({})
    })

    it('encodes form fields and parses form responses', async () => {
      const headers = { 'Content-Type': 'application/x-www-form-urlencoded' }
      nock(baseApiConfig.url).post('/form?flag=true', 'label=a%20b').reply(200, 'result=ok', headers)
      await expect(
        restClient.post({ path: '/form', query: 'flag=true', headers, data: { label: 'a b' } }),
      ).resolves.toEqual({
        result: 'ok',
      })
    })

    it('can replay multipart fields on an opted-in retry', async () => {
      const fields = /name="labels"\s+one[\s\S]*name="labels"\s+two/
      nock(baseApiConfig.url).post('/upload', fields).reply(503).post('/upload', fields).reply(200, { ok: true })
      await expect(
        restClient.post({ path: '/upload', multipartData: { labels: ['one', 'two'] }, retry: true }),
      ).resolves.toEqual({ ok: true })
    })

    it('uses the standard retry policy when a custom handler defers the decision', async () => {
      nock(baseApiConfig.url).get('/items').reply(503).get('/items').reply(200, { count: 1 })
      await expect(restClient.get({ path: '/items', retryHandler: () => () => undefined })).resolves.toEqual({
        count: 1,
      })
    })

    it('sends pre-serialised JSON without quoting it a second time', async () => {
      const headers = { 'Content-Type': 'application/json', 'Accept-Encoding': 'identity' }
      nock(baseApiConfig.url).post('/submit', { submitted: true }).reply(200, 'ok', { 'Content-Type': 'text/plain' })
      await expect(
        restClient.post({ path: '/submit', headers, data: '{"submitted":true}', raw: true }),
      ).resolves.toMatchObject({ text: 'ok', status: 200 })
    })

    it('fails before sending a request when a required token cannot be resolved', async () => {
      const client = new RestClient('api-name', baseApiConfig, console)
      await expect(client.get({ path: '/items' }, systemAuthOptions)).rejects.toThrow('No authentication client')
      await expect(client.get({ path: '/items' }, { tokenType: TokenType.USER_TOKEN, user: {} })).rejects.toThrow(
        'No user token',
      )
    })

    it('preserves status but not response fragments on malformed JSON', async () => {
      nock(baseApiConfig.url).get('/bad-json').reply(400, 'not JSON', { 'Content-Type': 'application/json' })
      await expect(restClient.get({ path: '/bad-json' })).rejects.toMatchObject({
        message: 'Invalid JSON response',
        responseStatus: 400,
        data: undefined,
      })
    })
  })

  describe('stream', () => {
    afterEach(() => {
      nock.cleanAll()
    })

    it('should stream data successfully with a system token', async () => {
      nock('http://localhost:8080', {
        reqheaders: { authorization: 'Bearer some_system_jwt' },
      })
        .get('/api/test-file')
        .reply(200, 'this is some file content', { 'Content-Type': 'application/x-zip-compressed' })

      const readable = await restClient.stream({ path: '/test-file' }, systemAuthOptions)
      const receivedData = await readAll(readable)

      expect(receivedData).toEqual('this is some file content')
      expect(nock.isDone()).toBe(true)
    })

    it('should stream data successfully with a user token', async () => {
      nock('http://localhost:8080', {
        reqheaders: { authorization: 'Bearer some_user_jwt' },
      })
        .get('/api/test-file')
        .reply(200, 'some user file content', { 'Content-Type': 'application/x-zip-compressed' })

      const readable = await restClient.stream({ path: '/test-file' }, userAuthOptions)
      const receivedData = await readAll(readable)

      expect(receivedData).toEqual('some user file content')
      expect(nock.isDone()).toBe(true)
    })

    it('should stream data without auth if undefined', async () => {
      nock('http://localhost:8080')
        .matchHeader('authorization', val => val === undefined)
        .get('/api/test-file')
        .reply(200, 'public file content', { 'Content-Type': 'application/x-zip-compressed' })

      const readable = await restClient.stream({ path: '/test-file' }, undefined)
      const receivedData = await readAll(readable)

      expect(receivedData).toEqual('public file content')
      expect(nock.isDone()).toBe(true)
    })

    it('should stream data with a raw token if a string is given', async () => {
      nock('http://localhost:8080', {
        reqheaders: { authorization: 'Bearer raw_stream_jwt' },
      })
        .get('/api/test-file')
        .reply(200, 'stream content for raw token', { 'Content-Type': 'application/x-zip-compressed' })

      const readable = await restClient.stream({ path: '/test-file' }, 'raw_stream_jwt')
      const receivedData = await readAll(readable)

      expect(receivedData).toEqual('stream content for raw token')
      expect(nock.isDone()).toBe(true)
    })

    it('should include additional headers if provided', async () => {
      nock('http://localhost:8080', {
        reqheaders: {
          authorization: 'Bearer some_system_jwt',
          'x-custom-header': 'some-custom-value',
        },
      })
        .get('/api/test-file')
        .reply(200, 'content with custom header', { 'Content-Type': 'application/x-zip-compressed' })

      const readable = await restClient.stream(
        {
          path: '/test-file',
          headers: { 'X-Custom-Header': 'some-custom-value' },
        },
        systemAuthOptions,
      )

      const receivedData = await readAll(readable)
      expect(receivedData).toEqual('content with custom header')
      expect(nock.isDone()).toBe(true)
    })

    it('should handle failures', async () => {
      const res = new PassThrough() as unknown as express.Response
      res.set = jest.fn()

      nock('http://localhost:8080', {
        reqheaders: { authorization: 'Bearer some_system_jwt' },
      })
        .get('/api/test-file')
        .reply(500)

      await expect(restClient.stream({ path: '/test-file' }, systemAuthOptions)).rejects.toThrow()

      expect(nock.isDone()).toBe(true)
    })

    it('should support a custom timeout if provided', async () => {
      nock('http://localhost:8080', {
        reqheaders: { authorization: 'Bearer some_system_jwt' },
      })
        .get('/api/test-file')
        .delay(250)
        .reply(200, 'this is some file content', { 'Content-Type': 'application/x-zip-compressed' })

      const readable = await restClient.stream(
        { path: '/test-file', timeout: { response: 300, deadline: 350 } },
        systemAuthOptions,
      )
      const receivedData = await readAll(readable)

      expect(receivedData).toEqual('this is some file content')
      expect(nock.isDone()).toBe(true)
    })
  })

  describe('make bespoke rest call', () => {
    afterEach(() => {
      nock.cleanAll()
    })

    it('should get data successfully with a system token', async () => {
      nock('http://localhost:8080', {
        reqheaders: { authorization: 'Bearer some_system_jwt' },
      })
        .get('/api/some-path')
        .reply(200, { message: 'some response' })

      const receivedData = await restClient.makeRestClientCall<string>(
        systemAuthOptions,
        async ({ token, agent }): Promise<string> => {
          const response = await new Promise<http.IncomingMessage>((resolve, reject) => {
            const headers = { authorization: `Bearer ${token}` }
            http.get(`${baseApiConfig.url}/some-path`, { agent, headers }, resolve).on('error', reject)
          })
          const result = (await json(response)) as { message: string }
          return result.message
        },
      )

      expect(receivedData).toEqual('some response')
      expect(nock.isDone()).toBe(true)
    })
  })
})
