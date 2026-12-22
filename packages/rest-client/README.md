# @ministryofjustice/hmpps-rest-client

This package aims to standardize the way HMPPS TypeScript applications interact with external services by providing a reusable REST client.

## Features

- Standardized HTTP request handling for HMPPS services
- Automatic request retries
- Authentication token management (supports system and user tokens)
- Streamed responses for large payloads
- Request logging and error handling
- Configurable timeouts and request headers

## Status

**This library is currently: ready to adopt.**

 Teams are encouraged to use this library. Please provide feedback via slack to the #typescript channel.

## Usage

Usage is best demonstrated by the [HMPPS typescript template](https://github.com/ministryofjustice/hmpps-template-typescript) as it is already included.
New projects based on this template will automatically adopt this package.

### Migrating to 3.x

The client uses Node's HTTP and HTTPS modules with the existing keepalive agents. Upgrade
`hmpps-auth-clients` to 4.x and `hmpps-monitoring` to 3.x alongside this package if you use them.
Remove any direct production dependency on SuperAgent once you have migrated your own calls.

- Set `url` and `path` to the final endpoint. Redirects now go to the error handler with the
  original `responseStatus`; the client never sends a second request to the redirect target.
- Multipart **uploads** still use `files` and `multipartData`. Multipart **responses** are rejected,
  not parsed. For binary downloads, set `responseType: 'blob'` to receive a Node `Buffer`.
- `raw: true` returns a `RawResponse<T>` with `status`, `statusCode`, `headers`, `body`, optional
  `text` and `req.method`, not a SuperAgent response. Headers use Node's `IncomingHttpHeaders`.
  Custom retry callbacks receive either a transport error or a `RawResponse` as the second argument
  for HTTP failures. GET and DELETE retry transient failures twice by default; writes require `retry: true`.
- `makeRestClientCall` provides `{ token, agent }`, no longer `superagent`. Prefer the standard
  methods where possible. For bespoke calls, use the matching `node:http` or `node:https` module
  with the supplied agent. The callback is responsible for the destination, authentication, timeouts
  and response handling.

### RestClient

The package provides an abstract RestClient class that you can extend to create API clients tailored to your service needs.

```ts
import { ApiConfig, RestClient } from '@ministryofjustice/hmpps-rest-client'

class ExampleApiClient extends RestClient {
  constructor() {
    super(
      'example-api',
      {
        url: 'https://example.com/api',
        timeout: {
          response: 5000,
          deadline: 10000,
        },
        agent: { maxSockets: 100 },
      } as ApiConfig,
      console, // Replace with a proper logger in production
      {
        getToken: async () => 'your-system-token', // Replace with a token management strategy
      },
    )
  }

  async getExampleData(username: string) {
    return this.get({ path: '/example-data' }, asSystem(username))
  }

  async postJsonData(username: string, jsonRequestBody: object) {
    return this.post({ path: '/example-data', data: jsonRequestBody }, asSystem(username))
  }

  async postMultipartData(username: string, file: { buffer: Buffer; originalname: string }, multipartRequestBody: object) {
    return this.post({ path: '/example-data', files: { upload: file }, multipartData: multipartRequestBody }, asSystem(username))
  }
}

export default new ExampleApiClient()
```

When using `hmpps-auth-clients` and dependency injection this might look like:

```ts
import { ApiConfig, AuthenticationClient, RestClient } from '@ministryofjustice/hmpps-rest-client'
import config from '../config'
import logger from '../../logger'

export default class ExampleApiClient extends RestClient {
  constructor(authenticationClient: AuthenticationClient) {
    super('Example API Client', config.apis.exampleApi as ApiConfig, logger, authenticationClient)
  }
  ...
}
```

```ts
// data/index.ts
const tokenStore = config.redis.enabled ? new RedisTokenStore(createRedisClient()) : new InMemoryTokenStore()
const authClient = new AuthenticationClient(config.apis.hmppsAuth, logger, tokenStore)
const client = new ExampleApiClient(authClient)
```

### Proxy-Aware Keepalive Agents

If you need outbound requests to use a proxy while still reusing keepalive sockets, pass proxy settings as part of the
`agent` configuration.

```ts
const apiConfig: ApiConfig = {
  url: 'https://example.com/api',
  timeout: {
    response: 5000,
    deadline: 10000,
  },
  agent: {
    timeout: 5000,
    proxyEnv: {
      HTTPS_PROXY: process.env.HTTPS_PROXY,
      NO_PROXY: process.env.NO_PROXY,
    },
  },
}
```

Alternatively, the rest client supports the `NODE_USE_ENV_PROXY` environment variable to automatically read proxy variables (`HTTPS_PROXY`, `HTTP_PROXY` and `NO_PROXY`) from the environment. 

Setting `NODE_USE_ENV_PROXY` will override any proxy configuration that is programatically configured.

### Authentication

This library accepts an optional `AuthenticationClient` provider which implements
a `getToken` endpoint, used for return system tokens.

Additionally, the library provides

- `asSystem` - for generating authentication options for making a request with a system token.
- `asUser` - for generating authentication options for making a request with a user token.
- You may also use the raw JWT string by passing it in place of authOptions.

### Error handling

The client passes a `SanitisedError` without request headers to the `ErrorHandler` (or `ErrorLogger`
for streams). Response headers and data can still contain sensitive information. The default logger
records the failure code and status rather than the response payload.

The default `ErrorHandler` strategy is to simply log the error at warning level and then rethrow but this can be overriden on a per call or per client basis.

The status code of the response is mapped to an `responseStatus` which can be used to conditionally alter the handling of errors.

There are examples in `RestClient.test.ts` on how to coerce 404 response into null return values and also how to propagate the api response status in a format that express and the default error handler understands.

## Developing this package

This module uses rollup, to build:

`npm run lint-fix && npm run build && npm run test`

## Testing changes to this library

- `cd` to this directory and then link this library: `npm link`
- Utilise the in-development library within a project by using: `npm link @ministryofjustice/hmpps-rest-client`
