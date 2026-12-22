import { readFileSync } from 'fs'
import path from 'path'
import { mockClient } from 'aws-sdk-client-mock'
import { SendMessageCommand, SendMessageCommandInput, SQSClient } from '@aws-sdk/client-sqs'

import AuditClient from './AuditClient'

describe('AuditClient and the shared audit event schema', () => {
  const sqsMock = mockClient(SQSClient)

  const schema = JSON.parse(readFileSync(path.join(__dirname, '../../schema/schema/audit_event.avsc'), 'utf-8'))
  const schemaFields: string[] = schema.fields.map((field: { name: string }) => field.name)

  const setByTheApi = ['id']

  const notInTheSchemaYet = ['activityId']

  afterEach(() => {
    sqsMock.reset()
  })

  it('should send exactly the fields in the schema', async () => {
    sqsMock.on(SendMessageCommand).resolves({ MessageId: '123' })
    const auditClient = new AuditClient(
      {
        queueUrl: '',
        region: 'eu-west-2',
        serviceName: 'hmpps-service',
        enabled: true,
      },
      console,
    )

    await auditClient.sendMessage({
      what: 'EXAMPLE_EVENT',
      who: 'user1',
      subjectId: 'subject123',
      subjectType: 'CRN',
      operationId: '3f2a9c1e-8b4d-4e6f-a1c2-7d9e0b5f4a36',
      correlationId: 'request-123',
      activityId: '3f2a9c1e-8b4d-4e6f-a1c2-7d9e0b5f4a36',
      details: { extraDetails: 'example' },
    })

    const input = sqsMock.call(0).args[0].input as SendMessageCommandInput
    const sentFields = Object.keys(JSON.parse(input.MessageBody as string))

    expect(sentFields.sort()).toEqual(
      [...schemaFields.filter(field => !setByTheApi.includes(field)), ...notInTheSchemaYet].sort(),
    )
  })
})
