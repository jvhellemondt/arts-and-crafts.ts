# ADR-0010: The Command Handler Appends Through Its Repository; a Rejection Returns to the Caller

**Date:** 2026-07-21 (revised 2026-07-23, rewritten 2026-12-12 and 2026-12-18)
**Status:** Accepted
**Context:** v5 command handlers and their inbound adapters (`packages/v5`, `examples/v5`)

> **Rewritten 2026-12-18.** This ADR first made an accepted decision's events
> and intents persist atomically, through a transaction on a shared datasource.
> With intents removed (ADR-0005), it became one writer, `PersistDecision`, that
> appended an accepted decision's events or staged a rejected decision's
> rejection. A rejection is not a write, so that writer is gone too. The design
> below is what remains; the history is kept under "Alternatives Considered".

## Context

A command handler ends with a `Decision` (ADR-0003):

- **Accepted** — the events are the decision, and belong in the event store.
- **Rejected** — nothing happened. Only accepted decisions are events
  (ADR-0005), so there is nothing to write. The rejection is the answer to
  whoever sent the command.

## Decision

**1. The repository loads the decision state and appends accepted events.**

```ts
// examples/v5/modules/membership/useCases/commands/openMembership/repository.ts
append(events: MembershipEventV1[]): ResultAsync<void, GatewayFailure> {
  return this.eventStore
    .append(events, {})
    .mapErr((failure): GatewayFailure => ({ ...failure, code: "GATEWAY_FAILURE" }));
}
```

A concurrency conflict from the append guard (ADR-0013) reaches the handler as a
`GatewayFailure`, like any other failed append.

**2. The handler appends only an accepted decision, and returns the decision
either way.**

```ts
handle(command: OpenMembershipCommand): ResultAsync<OpenMembershipDecision, GatewayFailure> {
  return this.repository
    .load(command.payload.membershipId, command.payload.email)
    .map((state) => decideOpenMembership(state, command))
    .andThen((decision) =>
      decision.accepted
        ? this.repository.append(decision.events).map(() => decision)
        : okAsync(decision),
    );
}
```

A rejected decision stays in the Ok channel (ADR-0008).

**3. The inbound adapter stages the rejection, best effort.** It is the caller
that gets the rejection back, so it stages it in the outbox (ADR-0005), the way
it stages the `Invalid` and `Failure` outcomes it meets, and then answers 409.
If staging fails, it drops that failure, and the caller still gets the 409.

```ts
.andThen((command) => handler.handle(command))
.andThen((decision) =>
  decision.accepted
    ? okAsync(decision)
    : outbox
        .stage(decision.rejection)
        .orElse(() => okAsync(undefined))
        .map(() => decision),
)
```

**4. The rejection arrives with its metadata.** The decider sets it from the
command, with `causationId` pointing at the command, the way it gives its events
the command's metadata. The adapter stages the rejection as it is.

## Rationale

- **Only events are persisted.** A rejection records nothing, so the handler
  writes to one place, the event store, and only when there is something to
  write.
- **A rejection is an answer, not a write.** The handler returns it, and the
  adapter that called the handler decides what to do with it, as it already
  does for `Invalid` and `Failure`. So every outcome a command meets is staged
  in one place, the command's inbound adapter.
- **A decided command is not a failure.** Staging is best effort everywhere, so
  an offline outbox no longer turns a rejection into a 503.
- **The repository owns the use case's event store access.** It knows the
  stream keys to load and maps the store's failures to `GatewayFailure`, so the
  handler has one dependency and one failure value.

## Consequences

### Positive

- The handler has one dependency, the repository, and no outbox.
- The library has no writer capability to implement: a repository appends
  through `AppendToEventStore` (ADR-0013).

### Negative

- Every command handler repeats the branch on `decision.accepted`.
- Every inbound adapter of a command stages the rejection itself, next to the
  `Invalid` and `Failure` it already stages.
- The repository appends without versions, so the boundary is not defended
  end to end yet (ADR-0013).

## Alternatives Considered

### Alternative 1: `PersistDecision`, one writer for both branches

The previous version of this ADR. A `PersistDecision` capability took the whole
decision, and an `InMemoryDecisionWriter` appended the events of an accepted
one or staged the rejection of a rejected one, so the handler never branched.

**Removed on reconsideration.** It treated a rejection as something to persist,
and put the outbox behind the handler. The caller got a rejection that had
already been handled, and a rejection the outbox could not stage came back as a
`GatewayFailure`, so a decided command was answered with a 503.

### Alternative 2: The handler stages the rejection

Give the handler `StageOutcomes` as well as the repository.

**Rejected because:** the handler would take an outbox only to pass the
rejection on, while the inbound adapter already stages every other outcome of
the command.

### Alternative 3: Events and intents persisted atomically through a datasource transaction

The original version of this ADR. An accepted decision carried events *and*
intents, and the writer appended the one and staged the other inside a
transaction on a shared `InMemoryDatasource` (`begin()`/`commit()`/`rollback()`,
exposed as the `CoordinateTransactions` capability), so neither could land
without the other.

**Removed on reconsideration.** It closed a real gap while intents existed, but
with intents gone (ADR-0005) an accepted decision is a single write, and the
transaction had nothing left to coordinate.

### Alternative 4: A generic `withTransaction` unit-of-work port

**Rejected because:** no use case needs one.

## References

- ADR-0003: Command Handling — Pure Decider, Specifications, and Decision
- ADR-0005: Policies and the Outcome Outbox
- ADR-0008: Outbound Ports Return ResultAsync; Rejection Stays in the Ok Channel
- ADR-0009: Outcome Taxonomy — Rejection / Failure / Invalid Share an Outcome Base
- ADR-0011: A Portable Datasource — `StageTableRows`, `LoadTableRows`
- ADR-0013: Append Guards a Dynamic Consistency Boundary via Per-Concern Versions
- `packages/v5/src/module/adapters/outbound/capabilities/AppendToEventStore.ts`
- `packages/v5/src/module/adapters/outbound/capabilities/StageOutcomes.ts`
- `examples/v5/modules/membership/useCases/commands/openMembership/repository.ts`
- `examples/v5/modules/membership/useCases/commands/openMembership/handler.ts`
- `examples/v5/modules/membership/useCases/commands/openMembership/adapters/inbound/hono.ts`
