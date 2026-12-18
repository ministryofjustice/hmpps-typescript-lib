import { GetQueueAttributesCommand, SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs'
import type Logger from 'bunyan'
import type { AuditClientConfig } from './types/AuditClientConfig'
import { AuditEvent } from './types/AuditEvent'
import { SqsMessage } from './types/SqsMessage'
import { MessageOptions } from './types/MessageOptions'
import { SubjectType } from './types/SubjectType'
import { createProxyRequestHandler } from './helpers/proxySupport'

/**
 * Matches a signed session cookie value
 * i.e. `s:<id>.<signature>`
 */
const SIGNED_SESSION_ID = /^s(?::|%3A).+\..+$/i

/**
 * HMPPS Audit Client for sending audit events to SQS.
 *
 * This client handles the low-level communication with AWS SQS for sending audit messages.
 * It manages the SQS client configuration, message formatting, and error handling.
 *
 * @example
 * ```typescript
 * const auditClient = new AuditClient(
 *   {
 *     queueUrl: 'https://sqs.eu-west-2.amazonaws.com/123456789/audit-queue',
 *     region: 'eu-west-2',
 *     serviceName: 'my-service',
 *     enabled: true,
 *   },
 *   console
 * );
 *
 * // Send an event with a subject
 * await auditClient.sendMessage({
 *   what: 'VIEW_USER',
 *   who: 'john.doe',
 *   subjectType: 'CRN',
 *   subjectId: 'A123456',
 * });
 *
 * // Send an event without a subject
 * await auditClient.sendMessage({
 *   what: 'LOGIN',
 *   who: 'john.doe',
 *   subjectType: 'NOT_APPLICABLE',
 *   correlationId: 'request-123',
 * });
 * ```
 */
export default class AuditClient {
  private sqsClient: SQSClient

  private queueUrl: string

  private serviceName: string

  private enabled: boolean

  private maxMessageBytes?: Promise<number>

  /**
   * Creates a new HMPPS Audit Client instance.
   *
   * @param config - Configuration for the audit client including SQS queue details
   * @param logger - Logger instance (bunyan Logger or Console) for logging audit operations
   *
   * @example
   * ```typescript
   * const client = new AuditClient(
   *   {
   *     queueUrl: process.env.AUDIT_SQS_QUEUE_URL,
   *     region: process.env.AUDIT_SQS_REGION,
   *     serviceName: 'my-hmpps-service',
   *     enabled: process.env.AUDIT_ENABLED === 'true',
   *   },
   *   logger
   * );
   * ```
   */
  constructor(
    config: AuditClientConfig,
    private readonly logger: Logger | Console,
  ) {
    this.enabled = config.enabled
    this.queueUrl = config.queueUrl
    this.serviceName = config.serviceName
    this.sqsClient = new SQSClient({
      region: config.region,
      ...createProxyRequestHandler(config.queueUrl),
      ...config.clientConfig,
    })
  }

  /**
   * Sends an audit event message to the configured SQS queue.
   *
   * This method formats the audit event into an SQS message and sends it to AWS SQS.
   * It automatically adds service name and timestamp information to the message.
   * Supports both events with subjects and events without subjects (using `subjectType: 'NOT_APPLICABLE'`).
   *
   * @template T - The type of subject being audited, defaults to SubjectType
   * @param event - The audit event to send (AuditEvent)
   * @param messageOptions - Options controlling error handling behavior
   * @param messageOptions.logOnError - Whether to log errors (default: false)
   * @param messageOptions.throwOnError - Whether to throw errors (default: true)
   * @returns A promise resolving to the SQS SendMessageCommandOutput or null
   *
   * @throws {Error} If message sending fails and throwOnError is true
   *
   * @example Send an event with a subject
   * ```typescript
   * await client.sendMessage({
   *   what: 'VIEW_PRISONER',
   *   who: 'user@example.com',
   *   subjectType: 'PRISONER_ID',
   *   subjectId: 'A1234BC',
   * });
   * ```
   *
   * @example Send an event without a subject
   * ```typescript
   * await client.sendMessage({
   *   what: 'LOGIN',
   *   who: 'user@example.com',
   *   subjectType: 'NOT_APPLICABLE',
   *   correlationId: 'request-123',
   * });
   * ```
   *
   * @example Custom error handling
   * ```typescript
   * await client.sendMessage(
   *   {
   *     what: 'BACKGROUND_JOB',
   *     who: 'system',
   *     subjectType: 'NOT_APPLICABLE',
   *   },
   *   { logOnError: true, throwOnError: false }
   * );
   * ```
   */
  async sendMessage<T extends string = SubjectType>(event: AuditEvent<T>, messageOptions: MessageOptions = {}) {
    if (!this.enabled) return null

    const { logOnError = false, throwOnError = true } = messageOptions

    const sqsMessage = this.buildMessage(event)

    try {
      const messageResponse = await this.sqsClient.send(
        new SendMessageCommand({ MessageBody: JSON.stringify(sqsMessage), QueueUrl: this.queueUrl }),
      )

      this.logger.debug(`HMPPS Audit SQS message sent (${messageResponse.MessageId})`)

      return messageResponse
    } catch (error) {
      if (logOnError) this.logger.error(error, 'Error sending HMPPS Audit SQS message')
      if (throwOnError) throw error
    }
    return null
  }

  /**
   * Returns the largest `details` payload that can be sent with the given event without exceeding the queue's
   * `MaximumMessageSize`, measured in bytes of the final SQS message body.
   *
   * `details` is JSON encoded and then embedded in a JSON message, so quotes and backslashes cost extra and
   * multibyte characters count as their UTF-8 length. Use {@link measureDetailsBytes} to measure a candidate payload
   * in the same unit.
   *
   * The queue's `MaximumMessageSize` is read once with `GetQueueAttributes` (requires `sqs:GetQueueAttributes`) and
   * cached. If that call fails the error is thrown and the next call tries again.
   *
   * @param event - The event that will be sent. Any `details` it already has are ignored.
   * @returns The maximum number of bytes available for `details`
   *
   * @example
   * ```typescript
   * const event = { what: 'BULK_JOB', who: 'user1', subjectType: 'NOT_APPLICABLE' } as const
   * const max = await client.getMaxDetailsBytes(event)
   * if (client.measureDetailsBytes({ usernames }) > max) {
   *   // send a smaller payload
   * }
   * ```
   */
  async getMaxDetailsBytes<T extends string = SubjectType>(event: AuditEvent<T>): Promise<number> {
    const maxMessageBytes = await this.getMaxMessageBytes()
    const envelope = this.buildMessage({ ...event, details: undefined })
    const envelopeBytes = Buffer.byteLength(JSON.stringify({ ...envelope, details: '' }))
    return maxMessageBytes - envelopeBytes
  }

  /**
   * Returns the number of bytes the given `details` will add to the SQS message body once encoded.
   * Compare with the result of {@link getMaxDetailsBytes}.
   *
   * @param details - The `details` value of an audit event
   */
  measureDetailsBytes(details: unknown): number {
    const encoded = JSON.stringify(details)
    if (encoded === undefined) return 0
    // The surrounding quotes are already counted in the envelope
    return Buffer.byteLength(JSON.stringify(encoded)) - 2
  }

  private buildMessage<T extends string>(event: AuditEvent<T>): SqsMessage {
    return {
      what: event.what,
      who: event.who,
      subjectId: event.subjectId,
      subjectType: event.subjectType,
      operationId: event.operationId,
      correlationId: event.correlationId,
      activityId: this.safeActivityId(event.activityId),
      details: JSON.stringify(event.details),
      service: this.serviceName,
      when: new Date().toISOString(),
    }
  }

  private getMaxMessageBytes(): Promise<number> {
    if (!this.maxMessageBytes) {
      this.maxMessageBytes = this.fetchMaxMessageBytes().catch(error => {
        this.maxMessageBytes = undefined
        throw error
      })
    }
    return this.maxMessageBytes
  }

  private async fetchMaxMessageBytes(): Promise<number> {
    const { Attributes } = await this.sqsClient.send(
      new GetQueueAttributesCommand({ QueueUrl: this.queueUrl, AttributeNames: ['MaximumMessageSize'] }),
    )
    const maxMessageBytes = Number(Attributes?.MaximumMessageSize)
    if (!Number.isFinite(maxMessageBytes) || maxMessageBytes <= 0) {
      throw new Error('HMPPS Audit queue did not return a valid MaximumMessageSize')
    }
    return maxMessageBytes
  }

  /**
   * Drops an activityId that looks like a signed session cookie
   */
  private safeActivityId(activityId?: string): string | undefined {
    if (activityId && SIGNED_SESSION_ID.test(activityId)) {
      this.logger.warn('HMPPS Audit activityId looks like a signed session id and has been dropped from the event')
      return undefined
    }
    return activityId
  }
}
