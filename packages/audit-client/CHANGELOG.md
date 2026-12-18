# Change log

## 2.4.0

Non-breaking additions:
* Added `getMaxDetailsBytes(event)` and `measureDetailsBytes(details)` to `AuditClient` and `AuditService`, so callers can check that `details` will fit in an SQS message before sending. Sizes are in bytes of the final message body, allowing for `details` being JSON encoded twice and for multibyte characters. The queue's `MaximumMessageSize` is read once with `sqs:GetQueueAttributes` and cached; if it cannot be read, `getMaxDetailsBytes` throws.

## 2.3.0

Non-breaking additions:
* Added optional `operationId` to `AuditEvent` (and so `PageViewEventDetails`), passed through on the SQS message. HMPPS Audit already stores an `operationId` for each event, but the client had no way to send one. Set it to the App Insights operation
* Fixed a README example that still passed `sessionId`, which is not a field on `AuditEvent`.

## 2.2.0

Non-breaking additions:
* Added optional `activityId` to `AuditEvent` (and so `PageViewEventDetails`), passed through on the SQS message. This allows audit events from the same period of user activity to be tied together. It is optional for now so existing integrations are not broken.
* Added `REPORT_ID` as standard `SubjectType`
* Clarified the `subjectId` docs: it should only be omitted when `subjectType` is `NOT_APPLICABLE`, or `SEARCH_TERM` where there is no `primary` search term.

## 2.1.0

Move to node 26

## 2.0.0

First major release of the 2.0.0 release.

View previous changelogs for details but main breaking changes are:

* In audit payloads the `action` property has been renamed to `what` to more closely match the audit spec
* Construction of an audit service has changed - there are now options for creating directly from env vars and an option to explicitly configure.
* It no longer logs errors by default - instead it will throw. There are options to opt back into the existing behaviour.

Further details are in the project README.

## 2.0.0-beta.5

API change:
* Moving from `action` to `what` to make this more consistent with the spec.
* Renaming references to HmppsAuditClient to AuditClient to be consistent with exported type

## 2.0.0-beta.4

Couple of API changes:
* Making subject type ignorable to keep backwards compatibility. (This is a required field but not intending to get clients to update this now.)
* Making details a record of string to unknown

## 2.0.0-beta.3

SQS Audit logging was set to INFO resulting in verbose and noisy logging in prod environments with high volume usage of audited journeys. Reduced to DEBUG.

## 2.0.0-beta.2

NO_PROXY was being ignored, this has been addressed so it is now also respected and enforced

## 2.0.0-beta.1

Initial release of newly migrated hmpps-audit-client over to the typescript lib.

### Changes

This version has been mostly rewritten from the standalone hmpps-audit-client and an implementation written into the template project.

#### New features
The client is now proxy aware, see README for more details.

#### Breaking changes
- Creating the audit service has changed
- No longer logs errors by default

#### The API to create an `auditService` has changed.

Previously the service was automatically configured via environment variables:

```ts
import { auditService} from '@ministryofjustice/hmpps-audit-client'
```

To continue to automatically configure the service from env vars, instantiation is as follows:

```ts
import { AuditServiceFactory } from '@ministryofjustice/hmpps-audit-client'

const auditService = AuditServiceFactory.configureFromEnv(logger)
```

To have more control (using explicit configuration) you can use centralised env var loading and read from `config.ts`

```ts
import config from '../config.ts'
import { AuditServiceFactory } from '@ministryofjustice/hmpps-audit-client'

const auditService = AuditServiceFactory.createInstance(config.sqs.audit, logger)

// config.ts:
{
  sqs: {
    audit: {
      enabled: get('AUDIT_ENABLED', 'true') === 'true',
      queueUrl: get('AUDIT_SQS_QUEUE_URL', 'http://localhost:4566/000000000000/mainQueue', auditEnabled && requiredInProduction),
      serviceName: get('AUDIT_SERVICE_NAME', 'UNASSIGNED', auditEnabled && requiredInProduction),
      region: get('AUDIT_SQS_REGION', 'eu-west-2'),
    }
  }
}
```

View the README.md for more options

#### No longer logs errors by default

By default the library no longer logs audit errors by default - it assumes propagated errors will be logged by the application / default error handler.

This is to follow the paradigm that a log represents a stream of events, and only a single event should be "raised" for a given error and avoids having errors logged multiple times at different layers.
