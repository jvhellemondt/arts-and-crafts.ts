# ADR-0005: Policies and the Outcome Outbox

**Date:** 2026-07-18
**Status:** Accepted
**Context:** v5 policies and outbox (`packages/v5/.../useCases/policy`, `adapters/outbound`, `examples/v5`)

## Context

A decision often has a follow-up side effect: once a membership is opened, a
verification email goes out. The side effect must not run inside the pure
decider, must not run inside the handler that decides, and must survive a crash
between "the decision is stored" and "the effect is done".

Separately, bad outcomes (a rejected command, a failed call, an invalid input)
need to be observable beyond the synchronous response that reports them.

## Decision

### The event store holds only accepted decisions

Domain events record what our domain decided. A rejection, a failure, an invalid
input and the result of a side effect are not decisions of ours, so none of them
becomes a domain event. "The email was sent" is the email provider's fact:
nothing in our domain decides it, so there is no command for it and no event.

### A policy is a use case without a decision

Policies are the third kind of use case, next to commands and queries, with the
same three layers:

| Use case | Inbound adapter | Handler | Outbound adapter |
|---|---|---|---|
| Command | HTTP, Lambda | load, decide, persist | event store, outbox |
| Query | HTTP, Lambda | load | projection store |
| Policy | event-store subscription, provider webhook | map the trigger to a call | email gateway, outbox |

- **Inbound adapter** — what triggers the policy. An event-store subscription
  reads domain events from its own checkpoint (`LoadEventsFrom`,
  `LoadCheckpoint`, `AdvanceCheckpoint`, the same ports a projector uses). A
  webhook parses an external system's callback.
- **Handler** — `HandleEvent<TEvent, TResult>` (`useCases/policy/capabilities`).
  It maps the trigger to a call on an outbound port. It decides nothing, so it
  produces no events.
- **Outbound adapter** — the external system (`EmailGateway`), or the outbox.

An event-storming policy of the form "whenever X, then command Y" is not a
policy use case: Y decides, so the reaction is an event-store subscription
under `commands/Y/adapters/inbound/`. A policy use case is for a reaction that
only causes a side effect.

### Side effects are retried and idempotent

A subscription advances its checkpoint only after the handler succeeded, so a
failed or interrupted side effect runs again on the next tick (at-least-once).
The handler passes the triggering event's id as the idempotency key, so the
external system ignores a repeat. In the example,
`useCases/policies/sendVerificationEmail` sends the verification email for every
`MembershipOpened`, keyed by that event's id.

### External systems report back through policies

What happens after the call (delivered, bounced) comes back in the external
system's callback, correlated through data the handler attached and the system
echoes (`tags.correlationId` on `EmailMessage`). Its inbound adapter is a
webhook policy (`useCases/policies/reportEmailBounce`). A delivery is
observability only. A bounce is a bad outcome, so the handler stages it in the
outbox as a `Failure` in the flow of the email it reports on: its
`correlationId` is the one the email carried, and its `causationId` is the
report's id.

### The outbox is the message bus for bad outcomes

Whoever meets a bad outcome stages it, as it is, through `StageOutcomes`:

- the inbound adapter of a command stages the `Rejection` its handler returns
  (ADR-0010);
- the inbound adapters of commands and policies stage the `Invalid` and
  `Failure` outcomes they meet;
- a policy stages a `Failure` an external system reports.

Query adapters do not stage anything, so a read stays free of writes.

`stage(outcome)` takes the `Rejection`, `Failure` or `Invalid` itself, as a
`WithMetadata<Outcome>` (ADR-0009), so its `metadata` is required. Its `causationId` is the id of what
caused the outcome: the rejected command, the request, the triggering event or
the callback. `correlationId` carries the flow across all of them.

Whoever creates an outcome, or first receives it, has that metadata and sets
it:

- the decider on a `Rejection`, from the command;
- an inbound adapter on the `Invalid` it parses and the `Failure` it meets,
  from the request or the triggering event;
- a policy handler on a `Failure` an external system reports, from the report.

The outbox adds nothing to it. It is driven, directly or through a handler,
by an inbound adapter, so the metadata is set before an outcome reaches it.

No message type wraps an outcome, and no helper builds one: the outcome already
says what happened and what caused it, and how it is stored is the outbox
adapter's business. Staging an `Invalid` or a `Failure` on its way out of a
pipeline, or a `Rejection` returned by a handler, is best effort, and each
adapter does it itself: it attempts every failure, including a failure of the
datasource the outbox shares, and when the staging fails too it drops that
failure so the original outcome still reaches the caller.

The outbox is write-only for now: nothing reads or dispatches it yet. The
in-memory outbox stores each outcome with an id and the time it was staged.

A rejection is staged once per cause. Its row id is `Rejection#<causationId>`,
and the outbox writes no row whose id is already staged (a conditional
`PutItem` in a DynamoDB outbox). A rejection's cause is the command (ADR-0016),
so a retried command that is rejected again stages nothing new. A failure or an
invalid request gets a new UUIDv7 id on every attempt, because every attempt
is a separate occurrence.

### An event bus can carry outcomes instead of an outbox

The outbox is one adapter behind `StageOutcomes`, not the only one. An app can
publish its outcomes on an event bus instead, best effort, through an adapter
that implements the same port; the use cases do not change. This is valid
while nothing depends on an outcome arriving, which is already the case:
staging is best effort, and its failure is dropped. The outbox here is not a
transactional outbox either, because staging an outcome happens alongside no
other write.

An outcome bus has to keep to the rules the outbox keeps:

- an outcome is published as it is, with its `kind` and `metadata`, as its own
  message type or on its own topic, so no consumer takes a rejection for a
  domain or integration event;
- a rejection carries `Rejection#<causationId>` as its deduplication id, so a
  retried command that is rejected again is delivered once where the bus
  supports it, and a consumer can drop the repeat where it does not.

Once a consumer has to act on an outcome, for example telling a member their
request was rejected, best effort is no longer enough. The outcome then needs
durable delivery: an outbox with a relay that dispatches it, not a
fire-and-forget publish.

## Rationale

- **One kind of message records decisions.** The decider returns events or a
  rejection and knows nothing about the side effects that follow. A policy
  reacts to a fact, so adding a reaction never touches the decider.
- **No double write.** The trigger is already in the event store, so there is
  no second record to keep in step with the events, and no transaction around
  two writes (ADR-0010).
- **The external system's report is the evidence.** Whether an email was
  delivered comes from the provider, not from our own code vouching for itself.
- **Bad outcomes in one place, attributed.** Every rejection, failure and
  invalid input lands on the same bus, pointing at its cause and its flow,
  whatever the entry point.

## Consequences

- Side effects are asynchronous and at-least-once. External calls must be
  idempotent, keyed by the triggering event's id.
- A side effect that keeps failing holds its subscription at that event until
  it succeeds, and every attempt stages the failure again.
- An outcome on a best-effort bus can be lost, and cannot be queried or
  replayed later the way a stored one can. Nothing may depend on it arriving.
- A retried command that is rejected again stages no second rejection. If its
  rejection changed between attempts, the first one staged is the one kept.
- Every outbound call whose result matters needs correlation data the external
  system echoes back.
- Anything a handler sends that the domain later checks must be stable across
  retries. A verification token, for example, has to be decided and stored on
  `MembershipOpened`, not generated by the policy.
- The outbox records outcomes that nothing delivers yet.
- An outcome names no use case. A reader finds where it was met by following
  its `causationId`. A subscription that cannot load its events has
  no message to point at, so that failure's `causationId` is a fresh id.
- A staged outcome records no input. A rejected command or an invalid request
  is traceable only through its `correlationId`, for example to request logs.

## Alternatives Considered

### Only an outbox for outcomes

Every app stages its outcomes in an outbox, and nothing publishes them on a bus.

**Not chosen because:** the outbox buys durability, and the outcomes do not
need it while they are best effort. An app that already runs an event bus would
need a store and a dispatcher only to end up publishing on that bus anyway.

### Intents returned by the decider

The decider returns intents (`kind: "intent"`) next to its events. The handler
stores both atomically, an intent relay polls the outbox, dispatches each
intent to a `HandleIntent` registered by type, and marks it dispatched or
failed (`LoadPendingIntents`, `MarkIntentDispatched`, `MarkIntentFailed`).

**Rejected because:** an intent is a second message kind restating what the
events already say: `MembershipOpened` already means a verification email is
due. It forces a transaction around two writes, makes the decider name the
side effects that follow its decision, and mixes instructions with outcomes in
one outbox.

### A notification message wrapping the outcome

A `Notification` message (`kind: "notification"`, a `type` such as
`OpenMembershipRejected`, `useCase`, `payload`, `metadata` and the outcome as
`details`), built by `toNotification` and `toRejectionNotification` and staged
through `StageNotifications`, with `stageOutcome` for best-effort staging.

**Rejected because:** it is a second shape restating the outcome, and it needs
helpers to build it. Staging the outcome with its metadata says the same with
neither.

### A context of payload and metadata next to the outcome

`stage(outcome, { payload, metadata })`, with the context as a named
`OutcomeContext` or inline, and the payload being the input as far as the
adapter got: the command payload, the parsed body, the triggering event's
payload, or `null`.

**Rejected because:** the metadata belongs on the outcome, set by whoever
creates it. The payload meant something different at each site, was typed
`unknown`, and copied personal data into a second store; for a failure
triggered by an event, the event is already in the event store.

### Naming the use case on the staged outcome

A `useCase` field next to the staged outcome (`OpenMembership`,
`SendVerificationEmail`) naming where it was met.

**Rejected because:** `causationId` already points at what caused the outcome
and `correlationId` at the flow it belongs to. A name restates that as a
free-form string every adapter has to fill in.

### Sending the email inside a command handler

A `SendVerificationEmail` command whose handler loads state, decides, sends the
email and persists `VerificationEmailSent`.

**Rejected because:** side effects do not belong in the handler that decides,
and a crash between sending and persisting would either lose the record or send
again.

### A prepare command, a relay and a mark command

`PrepareVerificationEmail` records `VerificationEmailPrepared`, a relay sends the
email and dispatches `MarkVerificationEmailSent`, which records
`VerificationEmailSent`.

**Rejected because:** `MembershipOpened` already is the decision that an email is
due, so the prepared event repeats it. A relay that dispatches a command is an
outbound adapter that is also an inbound one. And there is nothing for the mark
command to decide.

### Recording delivery or a bounce as a domain event

**Rejected because:** delivery is the provider's fact and needs no decision, and
a bounce is a bad outcome. Neither belongs in the event store.

## References

- ADR-0001: Modular Functional-Core / Imperative-Shell Folder Structure
- ADR-0003: Command Handling
- ADR-0004: Query and Projection Handling (projectors use the same checkpoint ports)
- ADR-0006: Domain and Integration Events, and Checkpoints
- ADR-0009: Outcome Taxonomy — Rejection / Failure / Invalid
- ADR-0010: The Command Handler Appends Through Its Repository; a Rejection Returns to the Caller
- `packages/v5/src/module/useCases/policy/capabilities/HandleEvent.ts`
- `packages/v5/src/module/adapters/outbound/capabilities/StageOutcomes.ts`
- `examples/v5/modules/membership/useCases/policies/`
