# openMembership

Part of the [Membership](../../../README.md) bounded context.

## Overview

A prospective member opens a membership with a name and an email, through
`POST /membership/open`. The client chooses the command id and sends it in
`X-Command-ID`; Membership generates the membership id.

- **Accepted:** `MembershipOpened.v1` is appended to the event store, and the
  member gets `202` with the new membership id.
- **Already recorded:** the command id has events in the event store. The
  member gets the same `202` with the recorded membership id, and nothing is
  appended or staged.
- **Rejected:** a membership is already open for this email. The rejection is
  staged in the outbox and the member gets `409`.
- **Invalid or failed:** the command id is missing, or the body is missing,
  malformed or does not match the schema (`400`), or the event store cannot be reached (`503`). The outcome is
  staged in the outbox.

Nothing but `MembershipOpened.v1` is ever appended. Staging is best effort: if
the outbox cannot stage an outcome, the member gets the same response.

## Process

openMembership is the first step of onboarding: a prospective member opens a
membership, verifies their email, accepts the terms of service and activates
the membership.

```mermaid
flowchart LR
  subgraph s1 ["openMembership"]
    direction TB
    t1["Member:<br/>sign-up form"] --> c1["OpenMembership"] --> e2["MembershipOpened.v1"]
  end
  subgraph s2 ["listMemberships"]
    direction TB
    t3["Staff:<br/>membership list"] --- r3["ListMemberships"]
  end
  subgraph s3 ["sendVerificationEmail"]
    direction TB
    t4["SendVerificationEmail"]
  end
  subgraph s4 ["verifyEmail"]
    direction TB
    t5["Member:<br/>verification link"] --> c5["VerifyEmail"] --> e6["EmailVerified"]
  end
  subgraph s5 ["acceptTermsOfService"]
    direction TB
    t7["Member:<br/>terms form"] --> c7["AcceptTermsOfService"] --> e7["TermsOfServiceAccepted"]
  end
  subgraph s6 ["activateMembership"]
    direction TB
    t8["Member:<br/>activate"] --> c8["ActivateMembership"] --> e8["MembershipActivated"]
  end
  subgraph s7 ["sendWelcomeMail"]
    direction TB
    t9["SendWelcomeMail"]
  end
  s1 -- MembershipOpened.v1 --> s2
  s1 -- MembershipOpened.v1 --> s3
  s3 -- verification email --> s4
  s4 --> s5
  s5 --> s6
  s6 -- MembershipActivated --> s7
  classDef trigger fill:#ffffff,stroke:#495057,color:#212529
  classDef command fill:#cfe3ff,stroke:#1c4fa8,color:#0b2a5b
  classDef event fill:#ffd8a8,stroke:#c2410c,color:#5a2300
  classDef readModel fill:#c3f0c8,stroke:#2b8a3e,color:#0b3d17
  classDef automation fill:#dee2e6,stroke:#495057,color:#212529
  class t1,t3,t5,t7,t8 trigger
  class c1,c5,c7,c8 command
  class e2,e6,e7,e8 event
  class r3 readModel
  class t4,t9 automation
  style s1 stroke:#212529,stroke-width:4px
  style s2 fill:none,stroke:#adb5bd
  style s3 fill:none,stroke:#adb5bd
  style s4 fill:none,stroke:#adb5bd,stroke-dasharray:6 4
  style s5 fill:none,stroke:#adb5bd,stroke-dasharray:6 4
  style s6 fill:none,stroke:#adb5bd,stroke-dasharray:6 4
  style s7 fill:none,stroke:#adb5bd,stroke-dasharray:6 4
```

One column per slice, in the order they happen. In each column the trigger (a
person or an automation) is at the top, the command or read model in the
middle, the events at the bottom. Thick outline: this use case. Dashed: designed,
not built yet. Blue: commands, orange: events, green: read models, grey:
automations.

1. **openMembership** (this use case): the member opens a membership, and
   `MembershipOpened.v1` is appended.
2. **ListMemberships** picks up `MembershipOpened.v1` and shows the membership
   as `open` to staff.
3. **SendVerificationEmail** picks up `MembershipOpened.v1` and asks
   Notifications to send a verification email to the new address. If
   Notifications reports a bounce, the bounce is staged as a failure; nothing
   is appended.
4. **VerifyEmail**: the member follows the link in the email and hands back
   the verification token. `EmailVerified` is appended.
5. **AcceptTermsOfService**: the member accepts a known version of the terms.
   `TermsOfServiceAccepted` is appended.
6. **ActivateMembership**: once the email is verified and the terms are
   accepted, the member activates the membership. `MembershipActivated` is
   appended.
7. **SendWelcomeMail** picks up `MembershipActivated` and asks Notifications to
   send a welcome email.

What openMembership has to provide for the rest of the process:

- `MembershipOpened.v1` carries the membership id, the name and the email, so
  the verification email can be addressed and the list can show the member
  without reading anything else.
- The event's metadata carries the request's correlation id, which the
  verification email is tagged with and a bounce report hands back.

## Event model

```mermaid
flowchart TB
  t1["Member:<br/>sign-up form<br/>name, email"] --> c1["OpenMembership<br/>membershipId, name, email"] --> e1["MembershipOpened.v1<br/>membershipId, name, email"]
  classDef trigger fill:#ffffff,stroke:#495057,color:#212529
  classDef command fill:#cfe3ff,stroke:#1c4fa8,color:#0b2a5b
  classDef event fill:#ffd8a8,stroke:#c2410c,color:#5a2300
  classDef readModel fill:#c3f0c8,stroke:#2b8a3e,color:#0b3d17
  classDef automation fill:#dee2e6,stroke:#495057,color:#212529
  class t1 trigger
  class c1 command
  class e1 event
```

A rejection is not an event: it is staged in the outbox and does not appear on
the timeline.

## Sequence

```mermaid
sequenceDiagram
  autonumber
  actor Member
  participant Adapter as Inbound adapter<br/>(Hono or Lambda)
  participant Handler as OpenMembershipHandler
  participant Repository as OpenMembershipRepository
  participant Decider as decideOpenMembership
  participant EventStore as Event store
  participant Outbox

  Member->>Adapter: POST /membership/open { name, email }
  Adapter->>Adapter: metadata from X-Correlation-ID and X-Causation-ID, or new UUIDv7s
  Adapter->>Adapter: command id from X-Command-ID
  Adapter->>Adapter: parse the JSON body
  break no command id, no body, or malformed JSON
    Adapter-)Outbox: stage Invalid NO_COMMAND_ID, NO_BODY or MALFORMED_JSON, best effort
    Adapter-->>Member: 400 { code, reason }
  end
  Adapter->>EventStore: load([Command#35;commandId])
  break event store unavailable
    Adapter-)Outbox: stage Failure GATEWAY_FAILURE, best effort
    Adapter-->>Member: 503 { code: GATEWAY_FAILURE }
  end
  break the command was already recorded
    EventStore-->>Adapter: [MembershipOpened.v1]
    Adapter-->>Member: 202 { accepted: true, id: recorded membershipId }
  end
  Adapter->>Adapter: parse with openMembershipSchema
  break body does not match the schema
    Adapter-)Outbox: stage Invalid PARSE_FAILED with validationErrors, best effort
    Adapter-->>Member: 400 { code, reason }
  end
  Adapter->>Adapter: OpenMembership with the command id and a new membershipId
  Adapter->>Handler: handle(OpenMembership)
  Handler->>Repository: load(membershipId, email)
  Repository->>EventStore: load([Membership#35;membershipId, EmailRegistration#35;email])
  break event store unavailable
    EventStore-->>Repository: GatewayFailure
    Repository-->>Handler: GatewayFailure
    Handler-->>Adapter: GatewayFailure
    Adapter-)Outbox: stage Failure GATEWAY_FAILURE, best effort
    Adapter-->>Member: 503 { code: GATEWAY_FAILURE }
  end
  EventStore-->>Repository: events and versions
  Repository->>Repository: evolveOpenMembership into a DecisionState
  Repository-->>Handler: DecisionState and versions
  Handler->>Decider: decideOpenMembership(state, command)
  alt a membership is already open for this email
    Decider-->>Handler: rejected, MembershipAlreadyExists
    Handler-->>Adapter: rejected decision
    Adapter-)Outbox: stage the rejection, best effort
    Adapter-->>Member: 409 { code: MEMBERSHIP_ALREADY_EXISTS, reason }
  else no membership for this email
    Decider-->>Handler: accepted, [MembershipOpened.v1]
    Handler->>Repository: append([MembershipOpened.v1], versions)
    Repository->>EventStore: append(events, { ...versions, Command#35;commandId: 0 })
    opt a concern the decision read moved on, but not Command#35;commandId
      EventStore-->>Repository: CONCURRENCY_CONFLICT
      Repository-->>Handler: CONCURRENCY_CONFLICT
      Handler->>Repository: load, decide and append once more
      Note over Handler,Repository: the email is now claimed, so the second decision is usually the 409 above
    end
    alt append fails, the same command was appended meanwhile, or the second attempt conflicts too
      EventStore-->>Repository: failure
      Repository-->>Handler: failure
      Handler-->>Adapter: GatewayFailure
      Adapter-)Outbox: stage Failure GATEWAY_FAILURE, best effort
      Adapter-->>Member: 503 { code: GATEWAY_FAILURE }
    else appended
      EventStore-->>Repository: ok
      Repository-->>Handler: ok
      Handler-->>Adapter: accepted decision
      Adapter-->>Member: 202 { accepted: true, id: membershipId }
    end
  end
```

When staging fails, the adapter drops the staging failure and returns the same
response.

## Components and interfaces

![openMembership components](components.svg)

Source: [components.puml](components.puml).

| Port                                                                                                                                                  | Implementation                                                                        | Runs on                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `HandleCommand<OpenMembershipCommand, ResultAsync<OpenMembershipDecision, GatewayFailure>>`                                                           | [`OpenMembershipHandler`](../../../../../../modules/membership/useCases/commands/openMembership/handler.ts)                                              | In the adapter's process                                            |
| `LoadDecisionState<LoadedDecisionState, ResultAsync<LoadedDecisionState, GatewayFailure>>`: the decision state and the version of each concern it read | [`OpenMembershipRepository`](../../../../../../modules/membership/useCases/commands/openMembership/repository.ts), which also appends                    | In the adapter's process                                            |
| `EvaluateCandidate<DecisionState>`                                                                                                                    | [`MembershipDoesNotAlreadyExist`](../../../../../../modules/membership/useCases/commands/openMembership/specifications/MembershipDoesNotAlreadyExist.ts) | In the adapter's process                                            |
| `LoadDomainEvents`: `load(concerns)` returns the events tagged with any of them, and a version per concern                                            | `InMemoryEventStore`                                                                  | Memory today; DynamoDB `event_store` and `event_tags` in the target |
| `AppendToEventStore`: `append(events, versions)` writes the events and their tags, after checking each concern in `versions` is still at that version | `InMemoryEventStore`                                                                  | Memory today; DynamoDB `event_store` and `event_tags` in the target |
| `StageOutcomes` as the outbox: `stage(outcome)`                                                                                                       | `InMemoryOutbox`                                                                      | Memory today; DynamoDB `outbox` in the target                       |

The inbound adapters are [`hono.ts`](../../../../../../modules/membership/useCases/commands/openMembership/adapters/inbound/hono.ts) and
[`lambda.ts`](../../../../../../modules/membership/useCases/commands/openMembership/adapters/inbound/lambda.ts). They differ only in how they read
the request and write the response. Both take the event store and the outbox,
and build the repository and the handler themselves.

## Resources

The target on AWS. None of it is provisioned yet.

| Resource                                            | Used for                                         | Access pattern                                                                                                                                                   |
| --------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API Gateway HTTP API, route `POST /membership/open` | The request                                      | Lambda proxy integration, payload format 2.0                                                                                                                     |
| Lambda function `openMembership`                    | Runs the Lambda inbound adapter                  | One invocation per request                                                                                                                                       |
| DynamoDB table `event_tags`                         | Find a recorded command, load the decision state | `Query` on the concern: `Command#<commandId>` first, then `Membership#<membershipId>` and `EmailRegistration#<email>`                                            |
| DynamoDB table `event_store`                        | Load the decision state, append the event        | `BatchGetItem` on the global positions the tags point to; `TransactWriteItems` for the event and its three tags, conditional on each concern the decision read still being at its loaded version, and on no tag for `Command#<commandId>` |
| DynamoDB table `outbox`                             | Stage an outcome                                 | `PutItem`, for a rejection conditional on no row with its id                                                                                                     |

Today the Lambda function keeps its event store and outbox in memory: they last
while the function stays warm, and are not shared with any other function.

## Outcomes

| Outcome                                      | Response                          | Staged                                                       | Retried |
| -------------------------------------------- | --------------------------------- | ------------------------------------------------------------ | ------- |
| Accepted, `MembershipOpened.v1` appended     | `202 { accepted: true, id }`      | No: the event is in the event store                          | No      |
| Already recorded for this command id         | `202 { accepted: true, id }`      | No: nothing new happened                                     | No      |
| Rejection `MEMBERSHIP_ALREADY_EXISTS`        | `409 { code, reason }`            | Yes, once per command id, with its id as causation           | No      |
| Invalid `NO_COMMAND_ID`                      | `400 { code, reason }`            | Yes, with the request's metadata                             | No      |
| Invalid `NO_BODY`                            | `400 { code, reason }`            | Yes, with the request's metadata                             | No      |
| Invalid `MALFORMED_JSON`                     | `400 { code, reason }`            | Yes, with the request's metadata                             | No      |
| Invalid `PARSE_FAILED`                       | `400 { code, reason }`            | Yes, with `validationErrors` and the request's metadata      | No      |
| Failure `GATEWAY_FAILURE`, on load or append | `503 { code: "GATEWAY_FAILURE" }` | Yes, with the gateway and reason, and the request's metadata | No      |

The handler retries once by itself: when another append claimed the email
between its load and its append, it loads and decides again, and that second
decision is the answer. Otherwise the client retries, with the same
`X-Command-ID`.
A retry after a `503` is handled as if it were the first attempt. A retry after
a `202` that never arrived gets the same `202` and membership id. A rejected
command records nothing, so its retry is decided again and gets `409` again;
the outbox already holds its rejection, so nothing new is staged.
A retry with a new command id is a new command: after a `202` it gets `409`,
because the email is already claimed.

`NO_BODY` is a missing body on Lambda, and `{}` on Hono. An empty body on Hono
is `MALFORMED_JSON`; `{}` on Lambda is `PARSE_FAILED`.

## Rules and consistency

| Specification                                                                         | Rejection                                                                                                                                           | Satisfied when                                                               |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| [`MembershipDoesNotAlreadyExist`](../../../../../../modules/membership/useCases/commands/openMembership/specifications/MembershipDoesNotAlreadyExist.ts) | [`MembershipAlreadyExists`](../../../../../../modules/membership/useCases/commands/openMembership/specifications/MembershipDoesNotAlreadyExist.rejection.ts): `MEMBERSHIP_ALREADY_EXISTS`, "Membership already exists" | The decision state is `initial`: no `MembershipOpened.v1` for either concern |

The decision reads two concerns:

- `Membership#<membershipId>`: the membership itself. The id is new, so this
  concern has no events yet.
- `EmailRegistration#<email>`: every membership opened with this email. This is
  what keeps an email to one membership.

[`evolveOpenMembership`](../../../../../../modules/membership/useCases/commands/openMembership/evolve.ts) folds the events of both into a
`DecisionState`: `initial` with the id, or `open` with the id, name and email.
`MembershipOpened.v1` is tagged with both concerns, so the next decision for
the same email reads it.

`MembershipOpened.v1` is also tagged with `Command#<commandId>`, so the
adapter can find a command that was already recorded.

The append guards both concerns the decision read, at the versions they were
loaded at, and `Command#<commandId>` at version `0`:

- **Another membership claimed the email meanwhile.** `EmailRegistration#<email>`
  moved on, so the append is refused. The handler loads and decides once more:
  the email is now claimed, so the answer is `409`.
- **The same command was appended meanwhile.** `Command#<commandId>` moved on.
  The handler does not decide again, because that would reject the command
  against its own event; it answers `503`, and the client's retry finds the
  recorded events and gets `202`.
- **The second attempt is refused too.** The handler gives up and answers
  `503`.

The email is trimmed and lowercased when the body is parsed, so
`Ada@Example.com` and `ada@example.com`, with or without surrounding spaces,
are one claim, and the event carries the lowercased address.

## Contracts

### Request

`POST /membership/open`

| Header             | Required | Meaning                                                                             |
| ------------------ | -------- | ----------------------------------------------------------------------------------- |
| `X-Correlation-ID` | No       | Correlation id; a new UUIDv7 if absent                                              |
| `X-Causation-ID`   | No       | Causation id; a new UUIDv7 if absent                                                |
| `X-Command-ID`     | Yes      | Command id the client chose; the same on every retry, `400 NO_COMMAND_ID` if absent |

The body is JSON, parsed with
[`openMembershipSchema`](../../../../../../modules/membership/useCases/commands/openMembership/adapters/inbound/schema.ts):

| Field   | Type   | Rule                  |
| ------- | ------ | --------------------- |
| `name`  | string | Any string            |
| `email` | string | A valid email address, after trimming and lowercasing |

```json
{ "name": "Ada Lovelace", "email": "ada@example.com" }
```

### Responses

| Status | Body                                                                                            |
| ------ | ----------------------------------------------------------------------------------------------- |
| `202`  | `{ "accepted": true, "id": "<membershipId>" }`                                                  |
| `400`  | `{ "code": "NO_COMMAND_ID" \| "NO_BODY" \| "MALFORMED_JSON" \| "PARSE_FAILED", "reason": "…" }` |
| `409`  | `{ "code": "MEMBERSHIP_ALREADY_EXISTS", "reason": "Membership already exists" }`                |
| `503`  | `{ "code": "GATEWAY_FAILURE" }`                                                                 |

### Command

`OpenMembership`, [`command.ts`](../../../../../../modules/membership/useCases/commands/openMembership/command.ts):

| Field       | Value                                                        |
| ----------- | ------------------------------------------------------------ |
| `type`      | `"OpenMembership"`                                           |
| `kind`      | `"command"`                                                  |
| `id`        | From `X-Command-ID`                                          |
| `timestamp` | Milliseconds since the epoch                                 |
| `payload`   | `{ membershipId, name, email }`, `membershipId` a new UUIDv7 |
| `metadata`  | `{ correlationId, causationId }` from the request            |

### Event

`MembershipOpened.v1`, a domain event, consumed inside Membership by
listMemberships and sendVerificationEmail. It is not published to other
contexts.

| Field         | Value                                                                               |
| ------------- | ----------------------------------------------------------------------------------- |
| `type`        | `"MembershipOpened.v1"`                                                             |
| `kind`        | `"domain"`                                                                          |
| `id`          | UUIDv7                                                                              |
| `timestamp`   | Milliseconds since the epoch                                                        |
| `concerns`    | `["Membership#<membershipId>", "EmailRegistration#<email>", "Command#<commandId>"]` |
| `commandId`   | The command's id                                                                    |
| `commandType` | `"OpenMembership"`                                                                  |
| `payload`     | `{ membershipId, name, email }`                                                     |
| `metadata`    | The command's metadata                                                              |

In the event store each event is stored with its global position, its concerns
and when it was inserted.

### Staged outcome

An outbox row is `{ id, stagedAt, outcome }`, with `stagedAt` in milliseconds
since the epoch. A rejection's `id` is `Rejection#<command id>`, and a second
rejection for the same command is not staged; any other outcome's `id` is a
new UUIDv7. The outcome is one of:

| Outcome   | Fields                                                                                                                       |
| --------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Rejection | `kind: "rejection"`, `code: "MEMBERSHIP_ALREADY_EXISTS"`, `reason`, `metadata: { correlationId, causationId: <command id> }` |
| Invalid   | `kind: "invalid"`, `code`, `reason`, `validationErrors` for `PARSE_FAILED`, `metadata`                                       |
| Failure   | `kind: "failure"`, `code: "GATEWAY_FAILURE"`, `gateway`, `reason`, `metadata`                                                |

`validationErrors` is a list of `{ code, field, message }`, one per field that
did not match.
