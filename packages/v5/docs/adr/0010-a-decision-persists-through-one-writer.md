# ADR-0010: A Decision Persists Through One Writer

**Date:** 2026-07-21 (revised 2026-07-23, rewritten 2026-12-12)
**Status:** Accepted
**Context:** v5 outbound adapters and command handlers (`packages/v5`, `examples/v5`)

> **Rewritten 2026-12-12.** This ADR first made an accepted decision's events
> and intents persist atomically, through a transaction on a shared datasource.
> Intents were removed (ADR-0005), which left one write per decision, so the
> transaction was removed too. The design below is what remains; the history is
> kept under "Alternatives Considered".

## Context

A command handler ends with a `Decision` (ADR-0003). Each branch needs a
different write:

- **Accepted** — append the events to the event store.
- **Rejected** — stage the rejection in the outbox (ADR-0005), so it is
  observable beyond the synchronous response.

The handler should not branch on `decision.accepted` to choose between two
persistence dependencies, and staging a rejection needs context that only the
command has (`type`, `id`, `metadata`, `payload`), not the `Rejected` decision.

## Decision

**1. `PersistDecision`, one capability for both branches.**

```ts
// packages/v5/src/module/adapters/outbound/capabilities/PersistDecision.ts
export interface PersistDecision<
  TCommand extends Command,
  TDomainEvent extends DomainEvent,
  TRejection extends Rejection,
  TReturn = Promise<void | GatewayFailure>,
> {
  persist(decision: Decision<TDomainEvent, TRejection>, command: TCommand): TReturn;
}
```

**2. `InMemoryDecisionWriter` branches internally.**

```ts
// examples/v5/shared/adapters/outbound/DecisionWriter.InMemory.ts
persist(decision: Decision<TEvent, TRejection>, command: TCommand): ResultAsync<void, GatewayFailure> {
  if (!decision.accepted)
    return this.outbox.stage(decision.rejection, {
      useCase: command.type,
      payload: command.payload,
      metadata: { ...command.metadata, causationId: command.id },
    });

  return this.eventStore
    .append(decision.events)
    .mapErr((failure): GatewayFailure => ({ ...failure, code: "GATEWAY_FAILURE" }));
}
```

A concurrency conflict from the append guard (ADR-0013) reaches the handler as a
`GatewayFailure`, like any other failed append.

**3. The writer derives the rejection's context from the command.** `useCase`
is `command.type`, `payload` is the command's payload, and
`metadata.causationId` points at the command. The rejection itself is staged as
the decider returned it (ADR-0005).

**4. The handler is one unconditional chain.**

```ts
handle(command: OpenMembershipCommand): ResultAsync<OpenMembershipDecision, GatewayFailure> {
  return this.repository
    .load(command.payload.membershipId, command.payload.email)
    .map((state) => decideOpenMembership(state, command))
    .andThen((decision) => this.writer.persist(decision, command).map(() => decision));
}
```

## Rationale

- **The handler does not know which branch it is on.** `persist()` takes the
  whole decision and the command, so the writer chooses the write and the
  handler stays a straight line.
- **Nothing in the staged context is command-specific.** It is derived from
  any command, so the writer stays as generic as `append()` and `stage()`.
- **One write per branch needs no transaction.** The event store and the outbox
  may still share a datasource (ADR-0011), but neither branch has two writes
  that must land together.
- **One failure value.** `repository.load` and `writer.persist` run in sequence
  and each returns a single `GatewayFailure`, so the handler returns
  `ResultAsync<Decision, GatewayFailure>` without wrapping.

## Consequences

### Positive

- The handler has one persistence dependency and no branch.
- A Dynamo- or Postgres-backed writer has one capability to implement.

### Negative

- The staged `useCase` is taken from `command.type` at runtime, so a typo in a
  command's `type` is staged under the wrong use case without a compiler
  error.
- If a decision ever needs two writes that must land together again, a commit
  boundary has to come back (see Alternative 2).

## Alternatives Considered

### Alternative 1: One capability per branch on the handler

Give the handler an event-appending capability and `StageOutcomes`, and let
it branch on `decision.accepted`.

**Rejected because:** the handler would repeat the same branch in every command
use case, for a choice the writer can make from the decision itself.

### Alternative 2: Events and intents persisted atomically through a datasource transaction

The original version of this ADR. An accepted decision carried events *and*
intents, and the writer appended the one and staged the other inside a
transaction on a shared `InMemoryDatasource` (`begin()`/`commit()`/`rollback()`,
exposed as the `CoordinateTransactions` capability), so neither could land
without the other. Writes outside a transaction committed immediately, which let
a staged rejection share the same outbox.

**Removed on reconsideration.** It closed a real gap while intents existed, but
with intents gone (ADR-0005) each branch is a single write, and the transaction
had nothing left to coordinate.

### Alternative 3: A generic `withTransaction` unit-of-work port

**Rejected because:** no use case needs one.

### Alternative 4: The writer also stages failures

Route a `GatewayFailure` from the append through the writer's outbox.

**Rejected because:** the writer is where the failure happens, not where it is
met. The inbound adapter receives it and stages it, best effort (ADR-0005),
because an event store that is down may well take the outbox sharing its
datasource down with it.

## References

- ADR-0003: Command Handling — Pure Decider, Specifications, and Decision
- ADR-0005: Policies and the Outcome Outbox
- ADR-0008: Outbound Ports Return ResultAsync; Rejection Stays in the Ok Channel
- ADR-0009: Outcome Taxonomy — Rejection / Failure / Invalid Share an Outcome Base
- ADR-0011: A Portable Datasource — `StageTableRows`, `LoadTableRows`
- ADR-0013: Append Guards a Dynamic Consistency Boundary via Per-Concern Versions
- `packages/v5/src/module/adapters/outbound/capabilities/PersistDecision.ts`
- `packages/v5/src/module/adapters/outbound/capabilities/StageOutcomes.ts`
- `examples/v5/shared/adapters/outbound/DecisionWriter.InMemory.ts`
- `examples/v5/modules/membership/useCases/commands/openMembership/handler.ts`
