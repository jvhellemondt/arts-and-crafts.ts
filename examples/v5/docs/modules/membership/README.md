# Membership

## Purpose and language

Membership is the record of who a member is and where their membership is in
its lifecycle. Every other context that acts on a member knows that member
through Membership. Payments and Conduct also send events back in, which
Membership translates into its own commands.

| Term                        | Meaning                                                                                                                                                                                                                            |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Member                      | A person with a membership. Until the membership is activated, a prospective member.                                                                                                                                               |
| Membership                  | One member's lifecycle: `open` once opened, `active` once activated, `closed` once closed. Identified by a membership id, a UUIDv7 that Membership generates.                                                                      |
| Name                        | What the member is called.                                                                                                                                                                                                         |
| Email                       | The member's email address, trimmed and lowercased. A membership claims its email: no second membership opens with an email that is already claimed.                                                                                                       |
| Address                     | Where the member lives: street, an optional second line, city, an optional state, postal code and country code.                                                                                                                    |
| Terms of service acceptance | The version of the terms the member accepted and when they signed.                                                                                                                                                                 |
| Verification token          | A UUIDv7 sent in the verification email. Handing it back proves the member controls the email.                                                                                                                                     |
| Concern                     | What an event is about, written `<anchor>#<id>`: `Membership#<membershipId>` for a membership, `EmailRegistration#<email>` for a claimed email, `Command#<commandId>` for the command that caused it. A decision reads by concern. |
| Decision                    | What a command handler decides: accepted, with the events to append, or rejected, with a rejection. Only accepted decisions become events.                                                                                         |
| Outcome                     | Anything that is not an accepted decision: a rejection, a failure or an invalid request. Outcomes are staged in the outbox, best effort, and never appended to the event store.                                                    |
| Correlation id              | Ties together everything one request sets off. Taken from `X-Correlation-ID`, or a new UUIDv7.                                                                                                                                     |
| Command id                  | The client's id for a command. Taken from `X-Command-ID`, which is required, and sent again unchanged on a retry, so a command already recorded is answered, not handled twice.                                                    |
| Causation id                | What caused this message. Taken from `X-Causation-ID`, or a new UUIDv7. A rejection carries the command's id instead, a policy's failure the event's id, a bounce the report's id.                                                 |

## Context

![Membership system context](context.svg)

Source: [context.puml](context.puml).

| Neighbour       | Relationship                                                    | Contract                                                                                                                                                                                                                                                                                                                                          | Built                                                                |
| --------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Notifications   | Membership is upstream; it knows only the delivery request.     | Membership sends a delivery request `{ to, subject, body, idempotencyKey, tags: { correlationId } }`. Notifications sends each idempotency key once, and posts a delivery report to `POST /webhooks/email`: `{ type: "delivered" \| "bounced", id, idempotencyKey, recipient, tags: { correlationId }, reason }`, with `reason` only on a bounce. | Membership's side. An in-memory gateway stands in for Notifications. |
| Public Registry | Membership is upstream, published language.                     | Membership publishes `MembershipActivated`, `EmailChanged`, `AddressChanged` and `MembershipClosed`. The registry keeps its own member profile from them.                                                                                                                                                                                         | No                                                                   |
| Accreditation   | Membership is upstream, published language.                     | Membership publishes `MembershipActivated`, which lets a member request an assessment, and `MembershipClosed`, which revokes their certifications.                                                                                                                                                                                                | No                                                                   |
| CPD             | Membership is upstream, published language.                     | Membership publishes `MembershipActivated`, which opens the first CPD record, and `MembershipClosed`, which closes the current period.                                                                                                                                                                                                            | No                                                                   |
| Payments        | Partnership, with an anti-corruption layer on each side.        | Membership publishes `MembershipActivated`, which starts a subscription, and `MembershipClosed`, which cancels it. Payments publishes `PaymentReceived` and `PaymentFailed`, which Membership translates into its own commands.                                                                                                                   | No                                                                   |
| Conduct         | Conduct publishes, with an anti-corruption layer in Membership. | Conduct publishes `SanctionIssued`. An anti-corruption layer in Membership translates it into `SuspendMembership`, which Membership accepts only from Conduct or Payments.                                                                                                                                                                        | No                                                                   |

## Containers

![Membership containers](containers.svg)

Source: [containers.puml](containers.puml).

| Container                  | What it does                                                                                                                                                       | Runs on today                                                              |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| HTTP API                   | One inbound adapter per route. A command route appends accepted events and stages outcomes; a query route reads a read model; the webhook stages bounces.          | Hono on Node.js, port 3000; or a Lambda function per route.                |
| Event store                | Accepted decisions as events, in order of a global position, each tagged with its concerns. Read by concern for a decision, or from a position for a subscription. | Memory                                                                     |
| Outbox                     | Staged outcomes `{ id, stagedAt, outcome }`, where the outcome carries `kind`, `code`, `reason` and `metadata`. Write-only from this context.                      | Memory                                                                     |
| sendVerificationEmail      | Reads the event store from its checkpoint and sends a verification email for each `MembershipOpened.v1`.                                                           | A timer in the Node.js process, every second                               |
| listMemberships projector  | Reads the event store from its checkpoint and applies each event to the listMemberships read model.                                                                | A timer in the Node.js process, every 100 ms; in Lambda, before each query |
| listMemberships read model | A summary `{ id, name, email, status }` per membership id, and the projector's checkpoint.                                                                         | Memory                                                                     |
| Checkpoint store           | The global position sendVerificationEmail has handled.                                                                                                             | Memory                                                                     |

In the Node.js process, the event store and the outbox share one in-memory
datasource. Each Lambda function has its own, kept while the function stays
warm and lost on a cold start.

## Deployment

The target on AWS. None of it is provisioned yet.

![Membership deployment](deployment.svg)

Source: [deployment.puml](deployment.puml).

| Container                  | AWS resource                                                                                                                          |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP API                   | API Gateway HTTP API, payload format 2.0, with a Lambda function per route: `openMembership`, `listMemberships`, `reportEmailBounce`. |
| Event store                | DynamoDB tables `event_store`, keyed by global position, and `event_tags`, keyed by concern. `event_store` has a stream of new items. |
| Outbox                     | DynamoDB table `outbox`, keyed by id.                                                                                                 |
| sendVerificationEmail      | Lambda function `sendVerificationEmail`, woken by the stream on `event_store`. It reads the event store from its checkpoint.          |
| listMemberships projector  | Lambda function `listMembershipsProjector`, woken by the stream on `event_store`. It reads the event store from its checkpoint.       |
| listMemberships read model | DynamoDB table `projections`, one item per projection with its checkpoint.                                                            |
| Checkpoint store           | DynamoDB table `checkpoints`, one item per subscription.                                                                              |

The stream only wakes the two functions. Each reads the event store from its
checkpoint, not from the stream records, so a batch delivered twice changes
nothing. A DynamoDB stream serves at most two readers without throttling, so a
third subscription needs a fan-out.

## Use cases

### Commands

- [openMembership](useCases/commands/openMembership/README.md): a prospective
  member opens a membership with a name and an email.
- verifyEmail: the member hands back the verification token. Not built yet.
- acceptTermsOfService: the member accepts a version of the terms. Not built
  yet.
- activateMembership: the member activates a membership whose email is verified
  and whose terms are accepted. Not built yet.
- changeEmail: the member changes their email, which has to be verified again.
  Not built yet.
- changeAddress: the member changes their address. Not built yet.
- closeMembership: the membership is closed. Not built yet.
- suspendMembership and reinstateMembership: designed, no folder yet.

### Queries

- listMemberships: staff list the memberships, optionally by status. Built; no
  page yet.
- getMembership: one membership by id. Not built yet.

### Policies

- sendVerificationEmail: on `MembershipOpened.v1`, ask Notifications to send a
  verification email. Built; no page yet.
- reportEmailBounce: on a bounce report from Notifications, stage a failure.
  Built; no page yet.
- sendWelcomeMail: on `MembershipActivated`, ask Notifications to send a
  welcome email. Designed, no folder yet.
