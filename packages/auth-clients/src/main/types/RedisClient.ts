// Redis 5 and 6 use different default RESP types, but the token store uses the same commands on both.
export interface RedisClient {
  readonly isOpen: boolean
  connect(): Promise<unknown>
  get(key: string): Promise<string | Buffer | null>
  set(key: string, value: string, options: { EX: number }): Promise<unknown>
}
