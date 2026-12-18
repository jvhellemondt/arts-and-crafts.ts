# ADR-0011: A Portable Datasource — `StageTableRows`, `LoadTableRows`

**Date:** 2026-07-23 (revised 2026-12-12)
**Status:** Accepted
**Context:** v5 outbound adapters (`packages/v5`, `examples/v5`)

> **Revised 2026-12-12.** This ADR first also defined `CoordinateTransactions`
> (`begin()`/`commit()`/`rollback()`), the commit boundary that made an accepted
> decision's events and intents land together. Intents were removed
> (ADR-0005), an accepted decision is now a single append and a rejected one
> writes nothing (ADR-0010), and the capability was removed with them. See Alternative 3.

## Context

`InMemoryEventStore` and `InMemoryOutbox` read from and write to one
`InMemoryDatasource`: a shared `table name -> rows[]` store, the in-memory
counterpart of one database holding several tables. Written directly against
that concrete class, a store could not move to a real backend (DynamoDB,
possibly Postgres) without being rewritten, because a real `read()`/`write()`
is asynchronous and can fail.

Tests also need to see what a table actually holds, independent of any store's
own filtering: a handler test asserts that a rejection landed in the outbox,
and the outbox has no business-shaped read for that.

## Decision

Two capabilities in `packages/v5/src/module/adapters/outbound/capabilities/`,
generic over their return type like every other capability (ADR-0008):

```ts
export interface StageTableRows<TTable extends string = string, TReturn = Promise<void | GatewayFailure>> {
  write(table: TTable, rows: unknown[]): TReturn;
}

export interface LoadTableRows<TTable extends string = string, TReturn = Promise<unknown[] | GatewayFailure>> {
  read(table: TTable): TReturn;
}
```

A concrete datasource implements both, intersected:
`InMemoryDatasource implements StageTableRows<TableName, ResultAsync<void, GatewayFailure>>, LoadTableRows<TableName, ResultAsync<unknown[], GatewayFailure>>`.
`TTable` stays generic so each datasource pins its own table names
(`"event_store" | "event_tags" | "outbox"` for the in-memory one).

## Rationale

### Writes go through the shared primitive, reads do not

A store writes its rows through `StageTableRows.write()`, so the stores sharing
a datasource share one write path. A store's own reads stay its own:
`LoadDomainEvents` is still what `OpenMembershipRepository` depends on, and a
`DynamoEventStore` would `Query` its own table directly.

### `LoadTableRows` is for raw state

It is not a business-shaped read. It gives untyped access to whatever a table
holds, so a test can inspect the outbox or the event store whichever datasource
backs it, the same way `SimulateFaults` lets a test inject faults whichever
adapter it targets.

### No `neverthrow` dependency on `packages/v5`

Both interfaces default `TReturn` to a plain `Promise`; a concrete datasource
instantiates it as `ResultAsync<…, GatewayFailure>`. Interface methods are never
declared `async`, because `async` would wrap an already thenable `ResultAsync`
in another `Promise`.

### Naming

Capability names read as "has the ability to X", with the library's established
verbs (`Load`, `Append`, `Stage`, `Persist`, `Save`, `Advance`, `Simulate`).
`Table` is the term both planned backends use. `Rows` is the more SQL-flavoured
half (DynamoDB has items), kept because it is the term this layer already used.

## Consequences

### Positive

- A future `DynamoDatasource`/`PostgresDatasource` implements two small
  capabilities, and tests read raw state through the same port either way.
- `packages/v5` gains no dependency.

### Negative

- Each store's business-shaped capabilities (`LoadDomainEvents`,
  `AppendToEventStore`, `StageOutcomes`) remain backend-specific; a
  `DynamoEventStore` is still a full implementation of its own.
- `LoadTableRows` returns `unknown[]`, and callers cast to their row shape.
- `StageTableRows` keeps its name, although a write now lands immediately: there
  is no longer a commit that it stages for.
- No real backend implements these interfaces yet.

## Alternatives Considered

### Alternative 1: One combined `Datasource` interface

**Rejected because:** the library composes single-purpose capabilities, and
`LoadTableRows` has a different consumer (tests) than `StageTableRows` (stores).

### Alternative 2: A generic `read<TRow>(table)` on the port

**Rejected because:** an interface-level `TReturn` cannot wrap a type parameter
that only exists on the method call, so the port accepts `unknown[]` and callers
cast.

### Alternative 3: `CoordinateTransactions`, a commit boundary across stores

The original third capability: `begin()` held writes back, `commit()` submitted
them as one operation (the shape DynamoDB's `TransactWriteItems` needs) and
`rollback()` discarded them. It made an accepted decision's events and intents
land together.

**Removed on reconsideration.** With intents gone, no decision writes to two
stores, so there is nothing to coordinate. If a use case needs an atomic write
across stores again, this is the shape to bring back.

## References

- ADR-0005: Policies and the Outcome Outbox
- ADR-0008: Outbound Ports Return ResultAsync; Rejection Stays in the Ok Channel
- ADR-0010: The Command Handler Appends Through Its Repository; a Rejection Returns to the Caller
- `examples/v5/shared/adapters/outbound/InMemoryDatasource.ts`
- [AWS DynamoDB `TransactWriteItems`](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_TransactWriteItems.html)
