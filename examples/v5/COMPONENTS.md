# Example Application — Component Reference

This document describes every non-test source file in the `examples/` directory. It is aimed at developers who want to understand how the v5 library is used in practice and how to apply the same patterns in their own modules.

---

## Architecture Overview

The example application implements a **Membership** bounded context using CQRS and event sourcing. It is structured in four layers that map to distinct directories:

```
examples/
├── shared/           # Generic infrastructure shared across modules
│   ├── adapters/
│   │   ├── inbound/  # Framework-agnostic request helpers
│   │   └── outbound/ # In-memory implementations of outbound ports
│   └── utils/        # Pure utility functions
├── modules/
│   └── membership/
│       ├── core/     # Domain model: value objects, events
│       └── useCases/ # Commands, queries, and policies
└── shell/            # Application wiring and entrypoints (Hono, Lambda)
```

### How the layers compose

```
HTTP request · webhook · new event in the EventStore
    │
    ▼
Inbound Adapter (hono.ts / lambda.ts / eventStore.ts)
  — validates input with a Zod schema
  — constructs a typed Command or Query, or reads an event
  — stages an Invalid or Failure in the Outbox (commands and policies)
    │
    ▼
Handler (handler.ts)
  — loads DecisionState via Repository (commands)
    or loads Projection (queries)
  — calls decide() (commands only)
  — appends an accepted decision's events through the Repository (commands);
    a rejection is returned to the inbound adapter, which stages it in the Outbox
  — performs one side effect through an outbound port (policies)
    │
    ▼
EventStore (accepted decisions only)
Outbox (rejections, failures, invalid input)
ProjectionStore (read model)
    │
    ▼
Background workers
  — Policy subscriptions: EventStore → policy handler, each with its own checkpoint
  — Projector: advances read model from EventStore
```

A use case is a command (decides, persists a `Decision`), a query (reads a
projection) or a policy (reacts to an event or an external report with a side
effect, decides nothing and appends no events). Only accepted decisions go into
the event store; every bad outcome is staged in the outbox as it is, carrying
the metadata of what caused it — see [ADR-0005](../../packages/v5/docs/adr/0005-policies-and-the-outcome-outbox.md).

The domain layer (core/) never imports from infrastructure. All infrastructure flows through typed capability interfaces (`LoadDomainEvents`, `AppendToEventStore`, etc.) defined by the v5 library.

---

## Shared Infrastructure

### `shared/adapters/inbound/ParsedHonoBody.ts`

**Type:** Generic utility type

**What it is.** A helper type that describes the Zod input/output contract for Hono's `sValidator` middleware. It maps a Zod kind (`"json"` or `"query"`) to the raw input type and the parsed output type.

**Responsibilities.** Gives inbound adapters a typed surface for validator-parsed request bodies so editors can autocomplete both the raw form (what the client sends) and the parsed form (what the handler receives).

**Why to use it.** `sValidator` from `@hono/standard-validator` uses a `ParsedHonoBody`-shaped generic to type `c.req.valid(kind)`. Without it the return type would be `unknown`.

**How to use it.**

```ts
// schema.ts — declare the schema shape
export const schema = openMembershipCommandPayload.omit({ membershipId: true });

// hono.ts — the validator infers ParsedHonoBody automatically
route.post("membership/open", sValidator("json", schema), async (c) => {
  const body = c.req.valid("json"); // typed as z.output<typeof schema>
});
```

**Architecture fit.** Lives in the inbound adapter layer. Has no runtime behaviour — it is purely a TypeScript type.

---

### `shared/adapters/outbound/EmailGateway.ts`

**Type:** Outbound port interface + in-memory implementation

**What it is.** Defines `EmailGateway` — the contract for sending email — and `InMemoryEmailGateway`, a test-friendly implementation that collects sent messages in memory and supports fault simulation.

**Responsibilities.**
- `EmailGateway.send(message: EmailMessage): ResultAsync<void, GatewayFailure>` — send a single email.
- `EmailMessage.idempotencyKey` — a message whose key was already sent is not sent again, so a policy can retry safely.
- `EmailMessage.tags` — `{ correlationId }`, handed to the provider and echoed back in its delivery and bounce reports.
- `InMemoryEmailGateway.sent` — public array of all messages that have been sent, useful in tests.
- `SimulateFaults` — can be put in `"offline"` mode to make `send` return a `GatewayFailure`, allowing tests to verify error-handling paths.

**Why to use it.** Decouples policy handlers from a real email provider. In tests and local development the in-memory variant is used; in production it is swapped for a real SMTP or API-backed implementation that satisfies the same `EmailGateway` interface. The provider's own reports are the record of what was sent and delivered — there is no domain event for it.

**How to use it.**

```ts
// wiring (main.ts)
const emailGateway = new InMemoryEmailGateway();

// usage in a policy handler
emailGateway.send({
  to: event.payload.email,
  subject: "Please verify your email",
  body: `Hi ${event.payload.name}, click to verify your email.`,
  idempotencyKey: event.id,
  tags: { correlationId: event.metadata.correlationId },
});
```

**Architecture fit.** Outbound adapter layer. Depended on by policy handlers. The interface `EmailGateway` belongs to the application's port contracts; `InMemoryEmailGateway` is an adapter.

---

### `shared/adapters/outbound/InMemoryDatasource.ts`

**Type:** Outbound infrastructure — shared in-memory "database"

**What it is.** `InMemoryDatasource` is the physical storage `InMemoryEventStore` and `InMemoryOutbox` read from and write to — `table name -> rows` (`event_store`, `event_tags`, `outbox`), the in-memory stand-in for a single SQL connection with multiple tables. It implements the library's `LoadTableRows` (`read`) and `StageTableRows` (`write`); a `write()` lands in the table immediately.

**Why to use it.** Pointing both stores at the same datasource lets a test, or the shell, look at everything the app wrote in one place. It does not make writes atomic: an accepted decision is one append to the event store, and a rejection is staged separately by the inbound adapter, so there is nothing to coordinate — see [ADR-0010](../../packages/v5/docs/adr/0010-the-command-handler-appends-through-its-repository.md).

Injecting a shared `InMemoryDatasource` doesn't change where the data lives — `InMemoryEventStore` and `InMemoryOutbox` are still entirely in-memory either way. All `InMemoryDatasource` is is a `Map<TableName, unknown[]>` living in process memory; passing the same instance into both stores just means they read/write the same `Map` instead of each owning its own.

**How to use it.**

```ts
// standalone use (default) — each store owns its own datasource
const eventStore = new InMemoryEventStore<MembershipEventV1>();

// shared datasource
const datasource = new InMemoryDatasource();
const eventStore = new InMemoryEventStore<MembershipEventV1>(datasource);
const outbox = new InMemoryOutbox(datasource);

// read what was staged
const rows = await datasource.read<OutboxRow>(OUTBOX_TABLE);
```

**Architecture fit.** Outbound infrastructure layer, one level below `InMemoryEventStore`/`InMemoryOutbox`. Both stores are constructed against it.

---

### `shared/adapters/outbound/EventStore.InMemory.ts`

**Type:** Outbound adapter — event store

**What it is.** `InMemoryEventStore<TEvent>` is an append-only event store backed by an `InMemoryDatasource`. It implements three capability interfaces from the v5 library:

- `LoadDomainEvents<TEvent, Promise<TEvent[] | GatewayFailure>>` — load events by stream keys.
- `LoadEventsFrom<TEvent>` — load events from a global position (for projectors).
- `AppendToEventStore<TEvent, Promise<void | GatewayFailure>>` — append new events.
- `SimulateFaults` — can be set to `"offline"` mode.

**Responsibilities.** Provides a complete event store during tests and local development without requiring a real database. Assigns a sequential `globalPosition` to each stored event, which projectors use as a cursor.

**How to use it.**

```ts
const eventStore = new InMemoryEventStore<MembershipEventV1>();

// load events for a stream
const events = await eventStore.load([
  "Membership#membership-123",
  "EmailRegistration#user@example.com",
]);

// append new events
await eventStore.append(newEvents);

// simulate a database outage in tests
eventStore.simulate("offline");
const result = await eventStore.load([...]);
// result is a GatewayFailure, not an array
eventStore.restore();
```

**Architecture fit.** Outbound infrastructure layer. Consumed by openMembership's `Repository` (loads decision state and appends accepted events) and listMemberships' `Projector` (read side). The `sendVerificationEmail` policy reads it through `loadFrom`.

---

### `shared/adapters/outbound/CheckpointStore.InMemory.ts`

**Type:** Outbound adapter — checkpoint store

**What it is.** `InMemoryCheckpointStore` remembers the last global event position a subscriber has handled. It implements `LoadCheckpoint` and `AdvanceCheckpoint` (both returning `ResultAsync<…, GatewayFailure>`) and `SimulateFaults`.

**Why to use it.** Every policy subscription reads the event store at its own pace, so each needs its own checkpoint. A subscription advances only after its side effect succeeded, so a failed event is read again on the next tick.

**How to use it.**

```ts
const sendVerificationEmail = createSendVerificationEmailSubscription(
  eventStore,
  new InMemoryCheckpointStore(),
  emailGateway,
  outbox,
);
```

**Architecture fit.** Outbound adapter layer. One instance per subscription, constructed in `main.ts`.

---

### `shared/adapters/outbound/Outbox.InMemory.ts`

**Type:** Outbound adapter — outcome outbox

**What it is.** `InMemoryOutbox` is the message bus for bad outcomes, backed by an `InMemoryDatasource`. `stage(outcome)` takes a `Rejection`, a `Failure` or an `Invalid` carrying its `metadata`, and writes one `OutboxRow` — the outcome, an id and the time it was staged — to the `outbox` table. A rejection's id is `Rejection#<causationId>`, and a rejection whose id is already staged is not written again, so a retried command that is rejected again stages nothing new; a failure or invalid outcome gets a new UUIDv7 id on every attempt.

**Capabilities implemented:**
- `StageOutcomes` (as `Outbox`, see below) — accept outcomes from inbound adapters and policy handlers.
- `SimulateFaults` — `"offline"` mode returns a `GatewayFailure` from `stage`.

The outbox is write-only for now: nothing reads it yet.

**Why to use it.** A bad outcome never goes into the event store, but it is still worth recording: who sent what that was rejected, which side effect failed, which input did not parse. Staging is best effort: each adapter drops a failure to stage and still returns the original outcome.

**How to use it.**

```ts
const outbox = new InMemoryOutbox(datasource);

// in an inbound adapter: stage an Invalid or Failure, then return it as the error
parseJsonBody(c).orElse((invalid) =>
  outbox
    .stage({ ...invalid, metadata })
    .orElse(() => okAsync(undefined))
    .andThen(() => errAsync(invalid)),
);
```

**Architecture fit.** Outbound adapter layer. Written to by every command inbound adapter (the rejection its handler returns), by every command and policy inbound adapter (invalid input and failures), and by reportEmailBounce's `Handler` (bounces). Query adapters do not stage.

---

### `shared/adapters/outbound/Outbox.ts`

**Type:** Outbound port type

**What it is.** `Outbox = StageOutcomes<Outcome, ResultAsync<void, GatewayFailure>>` — the library's `StageOutcomes` capability as the example types it. `stage()` takes a `WithMetadata<Outcome>`: any `Rejection`, `Failure` or `Invalid`, with its `metadata` required.

**Architecture fit.** Outbound port. The inbound adapters, reportEmailBounce's `Handler` and the shell depend on this type, not on `InMemoryOutbox`, so any outbox that stages outcomes can be passed in.

---

### `shared/adapters/outbound/ProjectionStore.InMemory.ts`

**Type:** Outbound adapter — projection store

**What it is.** `InMemoryProjectionStore<TState>` is a checkpoint-aware in-memory store for a single read model. It implements:

- `LoadProjection<TState>` / `SaveProjection<TState>` — read and write the current projection state.
- `LoadCheckpoint` / `AdvanceCheckpoint` — track the last processed global event position so the projector can resume after a restart without reprocessing everything.
- `SimulateFaults`.

**Why to use it.** Projectors need to be idempotent and resumable. By storing the checkpoint alongside the projection, the projector can always pick up from where it left off, even in a crash-recovery scenario.

**How to use it.**

```ts
const store = new InMemoryProjectionStore<ListMembershipsProjection>(emptyProjection);

// projector usage
const checkpoint = await store.loadCheckpoint(); // returns last processed position
const events = await eventSource.loadFrom(checkpoint + 1, batchSize);
for (const stored of events) {
  const current = await store.load();
  await store.save(apply(current, stored.event));
  await store.advanceCheckpoint(stored.globalPosition);
}
```

**Architecture fit.** Outbound adapter layer. Used by listMemberships' `Projector`. The same instance is also injected into listMemberships' `Handler` for querying, so both the write-path (projector) and read-path (handler) share the same in-memory state.

---

### `shared/utils/createStreamKey.ts`

**Type:** Pure utility function

**What it is.** Constructs a `StreamKey` — a typed string of the form `"Anchor#id"` — from a domain anchor name and a domain identifier.

```ts
createStreamKey("Membership", "membership-123") // → "Membership#membership-123"
createStreamKey("EmailRegistration", "user@example.com") // → "EmailRegistration#user@example.com"
```

**Why to use it.** A `StreamKey` is the concurrency boundary in the event store. Events that share a stream key form a consistency group: loading events by stream key reconstructs the decision state for that entity or constraint. Using a factory function prevents typos and makes the anchor/id structure explicit.

**Anchors vs aggregates.** An anchor names a domain concept used as a concurrency fence (e.g. `Membership`, `EmailRegistration`). It does not imply aggregate lifecycle or behaviour. A single event can reference multiple stream keys (e.g. a `MembershipOpened` event concerns both the membership id and the email address, preventing duplicate email registration).

**Architecture fit.** Called inside `decide.ts` and `repository.ts` wherever stream keys must be constructed.

---

### `shared/utils/findConcern.ts`

**Type:** Pure utility function

**What it is.** Searches a `readonly StreamKey[]` for the first key whose anchor prefix matches a given type string.

```ts
findConcern(event.concerns, "EmailRegistration")
// returns "EmailRegistration#user@example.com" or undefined
```

**Why to use it.** When processing events in a projector or policy, you often need to extract the id embedded in a specific stream key without knowing its position in the array. `findConcern` provides a type-safe, prefix-matched lookup.

**Architecture fit.** Utility layer. Used wherever event concerns must be inspected to extract domain identifiers from a `DomainEvent`.

---

### `shared/utils/isFailure.ts`

**Type:** Type guard function

**What it is.** Narrows an unknown value to `GatewayFailure` by checking `value.kind === "failure"`.

```ts
const result = await eventStore.load(keys);
if (isFailure(result)) {
  // result is GatewayFailure — infrastructure is unavailable
  return result;
}
// result is TEvent[] — safe to use
```

**Why to use it.** Outbound adapters return `T | GatewayFailure` rather than throwing exceptions. `isFailure` is the idiomatic discriminant used throughout handlers and projectors to branch on the failure case without catching exceptions.

**Architecture fit.** Used in every handler, repository, and projector that calls an outbound adapter.

---

### `shared/utils/isRejection.ts`

**Type:** Type guard function

**What it is.** Narrows a `Decision<TEvent, TRejection>` to `Rejected<TRejection>` by checking `!value.accepted`.

```ts
const decision = decide(state, command);
if (isRejection(decision)) {
  return decision.rejection; // MembershipAlreadyExists
}
// decision is Accepted — safe to access decision.events
```

**Why to use it.** `Decision` is a discriminated union on `accepted`. `isRejection` keeps the branch readable and ensures TypeScript narrows the type correctly in both branches.

**Architecture fit.** Used in command handlers immediately after calling the `decide` function.

---

## Shell — Application Wiring

### `shell/main.ts`

**Type:** Application entry point

**What it is.** Creates and connects all infrastructure instances, wires them into the HTTP application, and starts background workers.

**Responsibilities.**
1. Instantiates shared infrastructure on one `InMemoryDatasource`: `InMemoryEventStore`, `InMemoryOutbox`, `InMemoryProjectionStore`.
2. Creates the `sendVerificationEmail` subscription with its own `InMemoryCheckpointStore` and an `InMemoryEmailGateway`.
3. Creates `ListMembershipsProjector`.
4. Passes the event store, outbox and projection store into `createHonoApp`.
5. Starts two `setInterval` loops — one for the `sendVerificationEmail` subscription (every 1 s, logging a failure) and one for `ListMembershipsProjector.tick()` (every 100 ms).
6. Serves the app on port 3000 and registers `SIGINT`/`SIGTERM` handlers that clear both timers and close the server.

**Architecture fit.** Shell layer — the single place where infrastructure is constructed and module concerns are composed. Nothing inside `modules/` or `shared/` imports from `shell/`.

---

### `shell/apps/hono/index.ts`

**Type:** HTTP application factory

**What it is.** `createHonoApp(eventStore, outbox, listMembershipsProjectionLoader)` creates a Hono application with all middleware and routes registered. The `openMembership` route loads from `eventStore` and appends accepted events to it; `outbox` is where the command and policy routes stage rejections, invalid input and failures.

**Responsibilities.**
- Applies production-grade middleware: `compress`, `cors`, `csrf`, `logger`, `requestId`, `secureHeaders`, `timeout(5000)`, `timing`, `trimTrailingSlash`.
- Registers `POST /membership/open` via `createOpenMembershipHonoHandler`.
- Registers `GET /memberships` via `createListMembershipsHonoHandler`.
- Registers `POST /webhooks/email` — the email provider's delivery and bounce reports — via `createReportEmailBounceHonoHandler`.
- Handles `404` and `500` with plain-text fallbacks.

**Why to use it.** Separates HTTP concerns (middleware, routing) from wiring concerns (which adapters to use). Accepts the outbound ports as typed capability intersections rather than concrete classes, so the app can be tested with any conforming implementation.

**Architecture fit.** Shell layer. Depends on inbound adapters from the module, and capability interfaces from the v5 library. Returns a standard Hono app, making it framework-agnostic at the boundary.

---

## Membership Module — Core

### `core/anchors.ts`

**Type:** Domain constants

**What it is.** Exports two string constants that name the module's stream key anchors:

```ts
export const ANCHOR_MEMBERSHIP = "Membership";
export const ANCHOR_EMAIL = "EmailRegistration";
```

**Why to use it.** Centralises anchor names to prevent silent mismatches between the `decide` function (which writes concerns) and the `repository` (which queries by concerns). Any change to an anchor name is caught at compile time everywhere it is imported.

---

### Domain Value Objects (`core/domain/`)

All value objects follow the same pattern: a Zod schema (named after the value object in camelCase) and a companion type that separates `input` (what the client sends) from `parsed` (the validated, branded form the domain uses).

```ts
// generic pattern
export const myValue = z.string().min(1).brand<"MyValue">();
export type MyValue = { parsed: z.infer<typeof myValue>; input: z.input<typeof myValue> };
```

**Branding** ensures that a raw `string` cannot be passed where an `Email` or `AggregateId` is expected. The schema is the single source of validation truth; it is reused in command payload schemas.

| File | Type | Constraint |
|------|------|-----------|
| `AggregateId.ts` | UUID v7 branded string | `z.uuid({ version: "v7" })` |
| `Email.ts` | RFC email branded string | `z.email()` |
| `Name.ts` | Non-empty branded string | `z.string()` |
| `Address.ts` | Branded object | Street, city, postal code, ISO country code (validated against `countries-list`) |
| `MembershipStatus.ts` | Branded enum | `"initial" \| "open" \| "active" \| "closed"` |
| `TosVersion.ts` | Non-empty branded string | `z.string().min(1)` |
| `SignedAt.ts` | ISO-8601 datetime with offset | `z.iso.datetime({ offset: true })` |
| `TosAcceptance.ts` | Branded composite | `{ version: TosVersion, signedAt: SignedAt }` |
| `VerificationToken.ts` | UUID v7 (unbranded) | `z.uuid({ version: "v7" })` |

**Architecture fit.** Core domain layer. Imported by event payloads, command payload schemas, and query payload schemas. Never import from `adapters/` or `useCases/`.

---

### `core/events/` — Domain Events

**Type:** `DomainEvent` interface extensions

**What it is.** Each event file declares an interface that extends `DomainEvent<TType, TPayload>` from the v5 library. The `kind` discriminant is `"domain"`. The `concerns` field (type `readonly StreamKey[]`) lists the stream keys that this event belongs to.

Currently implemented:

```ts
// MembershipOpenedV1.ts
export interface MembershipOpenedV1 extends DomainEvent<
  "MembershipOpened.v1",
  { membershipId: string; name: string; email: string }
> {}
```

The remaining event files (`AddressChangedV1`, `EmailChangedV1`, `EmailVerificationInvalidatedV1`, `EmailVerifiedV1`, `MembershipActivatedV1`, `MembershipClosedV1`, `TermsOfServiceAcceptedV1`) are scaffolded as empty stubs — placeholders for future use cases.

**`core/events/index.ts`** exports the union type `MembershipEventV1 = MembershipOpenedV1`, the single event type that the event store and projectors are parameterised on. Add new events to this union as use cases are implemented.

**Naming convention.** Event types use dot-notation versioning: `"MembershipOpened.v1"`. The `v1` suffix enables schema evolution — a future breaking change becomes `v2` and can be handled alongside `v1` in the same `switch`.

**Architecture fit.** Core domain layer. Events are produced by `decide.ts` files and consumed by `evolve.ts` and `projection.ts` files.

---

## Use Case: `openMembership` — Reference Pattern

This is the most fully elaborated use case in the codebase. Read it as the canonical example of how to implement a command use case.

### `command.ts`

**Type:** Command factory + payload schema

**What it is.** Defines:
- `OPEN_MEMBERSHIP = "OpenMembership"` — the command type constant.
- `openMembershipCommandPayload` — a Zod object schema validating `{ membershipId, name, email }`.
- `createOpenMembershipCommand(payload, metadata, id?)` — factory that produces a fully formed `Command<"OpenMembership", OpenMembershipCommandPayload>` with the given id (a new UUID v7 if absent) and current timestamp.
- `toOpenMembershipCommand({ id, payload, metadata })` — what the inbound adapters call: the client's command id, the parsed body, and a new server-side `membershipId`.
- `OpenMembershipCommand` — the inferred return type.

**Why to use it.** Putting the payload schema here (rather than in the inbound adapter) means it is reusable across any transport. The adapter strips `membershipId` from the HTTP request body (it is server-generated) via `openMembershipCommandPayload.omit({ membershipId: true })`.

```ts
const command = createOpenMembershipCommand(
  { membershipId: aggregateId.parse(uuidv7()), name, email },
  { correlationId, causationId },
);
```

---

### `decisionState.ts`

**Type:** Decision state union

**What it is.** The `DecisionState` that the decider reads. It is a discriminated union on `status`:

```ts
type DecisionState =
  | { status: "initial"; id: string }
  | { status: "open"; id: string; name: string; email: string };
```

**Why to use it.** The decider must know whether a membership exists before deciding. `DecisionState` is reconstructed by `evolve.ts` by folding past events. It is intentionally minimal — it contains only the fields needed to enforce the business rules in `decide.ts`, not a full view of the aggregate.

---

### `evolve.ts`

**Type:** State reducer (evolve function)

**What it is.** `evolve(aggregateId, events)` folds an array of `MembershipEventV1` events into a `DecisionState`, starting from `{ status: "initial", id: aggregateId }`.

```ts
case "MembershipOpened.v1":
  return { status: "open", id: state.id, name: event.payload.name, email: event.payload.email };
```

**Why to use it.** This is the event sourcing reconstruction step. The repository loads raw events from the store, then calls `evolve` to produce the current state before handing it to the decider. The function is pure — given the same events it always returns the same state — making it trivially testable.

---

### `decide.ts`

**Type:** Decider function

**What it is.** `decide(state, command)` applies business rules and returns a `Decision`.

**Logic:**
1. Check `MembershipDoesNotAlreadyExist` specification against `state`.
2. If rejected, return `{ accepted: false, rejection: { kind: "rejection", code: "MEMBERSHIP_ALREADY_EXISTS", ..., metadata } }`, with the command's metadata and the command's id as `causationId`.
3. If accepted, return `{ accepted: true, events: [MembershipOpenedV1] }`. Sending the verification email is not part of the decision — the `sendVerificationEmail` policy reacts to the event.

Key detail: the `MembershipOpenedV1` event is given **two** concerns:

```ts
concerns: [
  createStreamKey(ANCHOR_MEMBERSHIP, state.id),       // "Membership#<id>"
  createStreamKey(ANCHOR_EMAIL, command.payload.email), // "EmailRegistration#<email>"
],
```

This enforces that the same email address cannot be registered twice — the `EmailRegistration` stream key acts as a uniqueness fence across memberships.

**Architecture fit.** Pure function — no I/O, no side effects. Depends only on `DecisionState`, `OpenMembershipCommand`, and the specification.

---

### `decision.ts`

**Type:** Decision type alias

**What it is.** A named alias for the polymorphic `Decision` type from the v5 library, parameterised with the concrete event and rejection types for this use case:

```ts
import type { Decision as DecisionOf } from "@arts-and-crafts/v5/useCases/command/shapes";

export type Decision = DecisionOf<MembershipOpenedV1, MembershipAlreadyExists>;
```

The library's type is imported as `DecisionOf`, so the use case's own type can be called `Decision`.

**Why to use it.** Naming the decision type makes function signatures and test assertions readable and refactoring safe.

---

### `specifications/MembershipDoesNotAlreadyExist.ts`

**Type:** Specification (`EvaluateCandidate<DecisionState>`)

**What it is.** A class implementing `EvaluateCandidate<DecisionState>` from the v5 library. Its single method returns `true` when `candidate.status === "initial"`.

```ts
export class MembershipDoesNotAlreadyExist implements EvaluateCandidate<DecisionState> {
  isSatisfiedBy(candidate: DecisionState): boolean {
    return candidate.status === "initial";
  }
}
```

**Why to use it.** Named specifications make business rules explicit, self-documenting, and independently testable. The `EvaluateCandidate` interface allows the same specification to be composed or reused across multiple deciders without duplication.

---

### `specifications/MembershipDoesNotAlreadyExist.rejection.ts`

**Type:** Rejection type

**What it is.** `MembershipAlreadyExists extends WithMetadata<Rejection<"MEMBERSHIP_ALREADY_EXISTS">>` — the rejection the decider returns when `MembershipDoesNotAlreadyExist` is not satisfied, carrying the command's metadata. The handler returns it, and the inbound adapter stages it in the outbox as it is.

It sits next to its specification because that specification always has this rejection. The specification does not import it: the decider evaluates the specification and builds the rejection — see [ADR-0014](../../packages/v5/docs/adr/0014-a-rejection-is-colocated-with-its-specification.md).

**Why to use it.** A typed rejection makes the decider's "no" exhaustive to handle and precise to report: the adapter maps its `code` to `409`, and the outbox records it without a second shape.

---

### `repository.ts`

**Type:** Repository (event-sourced decision state)

**What it is.** `Repository` bridges the event store and the decider. It:

- implements `LoadDecisionState<LoadedDecisionState, ResultAsync<LoadedDecisionState, GatewayFailure>>` — loads events for both the membership and email stream keys, calls `evolve`, and returns the state with the version of each concern it read;
- appends the events of an accepted decision through `append(events, versions)`, and returns a failed append as an `AppendFailure`. A `CONCURRENCY_CONFLICT` names the concerns that moved on.

```ts
load(membershipId: string, email: string): ResultAsync<LoadedDecisionState, GatewayFailure> {
  const streamKeys = [
    createStreamKey(ANCHOR_MEMBERSHIP, membershipId),
    createStreamKey(ANCHOR_EMAIL, email),
  ];
  return this.eventStore.load(streamKeys).map(({ events, versions }) => ({
    state: evolve(membershipId, events),
    versions,
  }));
}

append(
  events: MembershipEventV1[],
  versions: Record<StreamKey, number>,
): ResultAsync<void, AppendFailure> {
  return this.eventStore.append(events, {
    ...versions,
    ...Object.fromEntries(events.map((event) => [commandConcern(event.commandId), 0])),
  });
}
```

The versions map guards each concern the decision read at its loaded version, so a decision made on stale state is refused (ADR-0013), and `Command#<commandId>` at `0`, so a command is appended at most once ([ADR-0016](../../packages/v5/docs/adr/0016-a-command-is-idempotent-by-its-client-chosen-id.md)).

**Why to use it.** The handler should not know about stream keys or event evolution — that is the repository's job. The repository is the single coupling point between the domain model and the event store, for reads and for the append — see [ADR-0010](../../packages/v5/docs/adr/0010-the-command-handler-appends-through-its-repository.md).

---

### `handler.ts`

**Type:** Command handler

**What it is.** `Handler` implements `HandleCommand<OpenMembershipCommand, ResultAsync<Decision, GatewayFailure>>`. It orchestrates the full command processing flow as one neverthrow chain, with the repository as its only dependency:

```
load state → decide → append the events if accepted → once more on a conflict over a read concern → return decision
```

```ts
handle(command: OpenMembershipCommand): ResultAsync<Decision, GatewayFailure> {
  return this.attempt(command)
    .orElse((failure) =>
      isConflictOverTheDecision(failure, command) ? this.attempt(command) : errAsync(failure),
    )
    .mapErr((failure): GatewayFailure => ({ ...failure, code: "GATEWAY_FAILURE" }));
}

private attempt(
  command: OpenMembershipCommand,
): ResultAsync<Decision, AppendFailure> {
  return this.repository
    .load(command.payload.membershipId, command.payload.email)
    .andThen(({ state, versions }) => {
      const decision = decide(state, command);
      return decision.accepted
        ? this.repository.append(decision.events, versions).map(() => decision)
        : okAsync(decision);
    });
}
```

`isConflictOverTheDecision` is true for a `CONCURRENCY_CONFLICT` that does not name `Command#<commandId>`: another command claimed a concern the decision read, so deciding again on fresh state gives the right answer, usually a rejection. When the command's own concern moved, the same command was appended meanwhile, and the handler does not decide again.

Only an accepted decision writes anything. A rejected decision is returned as it is, for the inbound adapter to stage and answer.

**Return type contract:**
- `Ok(decision)` where `decision.accepted` is `true` or `false` — both an accepted and a rejected decision are success values (ADR-009); the domain saying no is not an infrastructure error.
- `Err(GatewayFailure)` — infrastructure failed at `load` or at `append`, or the append conflicted and the handler gave up: the same command was appended meanwhile, or the second attempt conflicted too. All gateways are called sequentially (never combined), so one `GatewayFailure` value is enough — see [ADR-0010](../../packages/v5/docs/adr/0010-the-command-handler-appends-through-its-repository.md).

---

### `adapters/inbound/schema.ts`

**Type:** HTTP input schema

**What it is.** Derives the HTTP request body schema from the command payload by omitting `membershipId` (which is server-generated):

```ts
export const schema = openMembershipCommandPayload.omit({ membershipId: true });
```

Keeping it as a separate file means it can be tested independently and imported by the adapter without importing the full command module.

---

### `adapters/inbound/hono.ts`

**Type:** Inbound HTTP adapter (Hono)

**What it is.** `createOpenMembershipHonoHandler(eventStore, outbox)` builds the repository and handler and returns the Hono route handler for `POST /membership/open`.

**Responsibilities:**
1. Reads `X-Correlation-ID` and `X-Causation-ID` headers into the command's metadata, and the client's command id from the required `X-Command-ID` header (`commandIdFromHeaders`).
2. Parses the JSON body.
3. Loads the events already recorded for the command id (`loadRecordedCommand`). If there are any, the command was handled before: it answers `202` with the recorded membership id and does nothing else ([ADR-0016](../../packages/v5/docs/adr/0016-a-command-is-idempotent-by-its-client-chosen-id.md)).
4. Validates the body against `schema`, constructs the command (with the client's command id and a server-side `membershipId`) and hands it to the handler.
5. Stages the outcomes it meets in the outbox, best effort: the rejection the handler returns, as the decider made it, and a missing command id, a malformed body, a body that does not match the schema, or an infrastructure failure, with the request's metadata.
6. Maps the outcome to an HTTP response:
   - Accepted, now or before → `202` with `{ accepted: true, id }`.
   - Rejected → `409` with `{ code, reason }`.
   - Invalid → `400` with `{ code, reason }`.
   - `GatewayFailure` → `503`.

`adapters/inbound/lambda.ts` does the same for an API Gateway event.

---

## Use Cases: Remaining Commands

The following command use cases follow the same file-per-responsibility pattern as `openMembership`. Their files are currently empty stubs that define the expected directory structure. Document them here as each is implemented.

### `acceptTermsOfService`

**Files:** `command.ts`, `decide.ts`, `decision.ts`, `handler.ts`, `specifications/tosVersionMustBeKnown{,.rejection}.ts`, `adapters/inbound/http.ts`

**Purpose.** A member accepts a specific version of the terms of service. The decider checks that the ToS version is known (using `tosVersionMustBeKnown`) and produces a `TermsOfServiceAcceptedV1` event.

---

### `activateMembership`

**Files:** `command.ts`, `decide.ts`, `decision.ts`, `handler.ts`, `specifications/{emailMustBeVerified, membershipIsNotAlreadyActive, termsMustBeAccepted}{,.rejection}.ts`, `adapters/inbound/http.ts`

**Purpose.** A membership transitions from `open` to `active`. Three specifications must all be satisfied simultaneously: email is verified, terms are accepted, and the membership is not already active.

---

### `changeAddress`

**Files:** `command.ts`, `decide.ts`, `decision.ts`, `handler.ts`, `adapters/inbound/http.ts`

**Purpose.** Update the postal address for an active membership. Produces an `AddressChangedV1` event.

---

### `changeEmail`

**Files:** `command.ts`, `decide.ts`, `decision.ts`, `handler.ts`, `adapters/inbound/http.ts`

**Purpose.** Change the email address on a membership. Invalidates any existing email verification (produces `EmailVerificationInvalidatedV1`); a policy then sends a verification email to the new address.

---

### `closeMembership`

**Files:** `command.ts`, `decide.ts`, `decision.ts`, `handler.ts`, `adapters/inbound/http.ts`

**Purpose.** Transition a membership to `closed`. Produces a `MembershipClosedV1` event.

---

### `verifyEmail`

**Files:** `command.ts`, `decide.ts`, `decision.ts`, `handler.ts`, `specifications/emailMustMatchCurrent{,.rejection}.ts`, `adapters/inbound/http.ts`

**Purpose.** Mark a member's email as verified using a verification token. The `emailMustMatchCurrent` specification ensures the token corresponds to the address currently on the membership.

---

## Policy: `sendVerificationEmail`

A policy is an inbound adapter, a handler and an outbound adapter. It decides nothing, so it appends no events: its outcome is the side effect itself, or a failure staged in the outbox.

### `useCases/policies/sendVerificationEmail/handler.ts`

**Type:** Policy handler (`HandleEvent<MembershipOpenedV1, ResultAsync<void, GatewayFailure>>`)

**What it is.** `Handler` reacts to `MembershipOpened.v1` by sending an email via `EmailGateway`. It uses the event's id as the idempotency key, so handling the same event twice does not send a second email, and tags the message with the event's correlation id.

```ts
handle(event: MembershipOpenedV1): ResultAsync<void, GatewayFailure> {
  return this.email.send({
    to: event.payload.email,
    subject: "Please verify your email",
    body: `Hi ${event.payload.name}, click to verify your email.`,
    idempotencyKey: event.id,
    tags: { correlationId: event.metadata.correlationId },
  });
}
```

### `useCases/policies/sendVerificationEmail/adapters/inbound/eventStore.ts`

**Type:** Inbound adapter — event-store subscription

**What it is.** `createSendVerificationEmailSubscription(events, checkpoints, email, outbox, batchSize = 100)` returns a `tick()` that loads up to `batchSize` events after its checkpoint, hands every `MembershipOpened.v1` to the handler and advances the checkpoint past each event it handled.

On a failure it stages the failure (with the event's metadata, and the event's id as `causationId`), stops, and keeps its checkpoint, so the event is retried on the next tick. `main.ts` calls `tick()` every second.

---

## Policy: `reportEmailBounce`

### `useCases/policies/reportEmailBounce/report.ts`

**Type:** Inbound schema

**What it is.** `emailDeliveryReport` — a Zod discriminated union of the email provider's `delivered` and `bounced` reports, each with the report id, the message's idempotency key, the recipient and the tags the message was sent with.

### `useCases/policies/reportEmailBounce/handler.ts`

**Type:** Policy handler (`HandleEvent<EmailBounced, ResultAsync<void, GatewayFailure>>`)

**What it is.** `Handler` stages a bounce as a failure (`code: "EMAIL_BOUNCED"`) in the flow of the email it reports on: the `correlationId` comes from the report's tags, and the report's id is the `causationId`. A bounce is the provider's fact, not a decision, so it never becomes a domain event.

### `useCases/policies/reportEmailBounce/adapters/inbound/hono.ts`

**Type:** Inbound HTTP adapter (Hono) — webhook

**What it is.** `createReportEmailBounceHonoHandler(outbox)` handles `POST /webhooks/email`. It parses the report, hands a bounce to the handler and ignores a delivery. It responds `204` on success, `400` on a report that does not parse (staged as an `Invalid` of `ReportEmailBounce`) and `503` when the outbox is down.

---

## Query: `listMemberships`

### `query.ts`

**Type:** Query factory + payload schema

**What it is.** Mirrors the command pattern but for queries. Defines:
- `listMembershipsQueryPayload` — Zod schema with optional `status` filter.
- `createListMembershipsQuery(payload, metadata)` — factory returning a typed `Query<"ListMemberships", ...>`.
- `ListMembershipsQuery` — the inferred return type.

---

### `projection.ts`

**Type:** Projection state + apply function

**What it is.** Defines the read model for the `listMemberships` query:

```ts
export interface MembershipSummary { id: string; name: string; email: string; status: "open" }
export type Projection = Record<string, MembershipSummary>;
export const emptyProjection: Projection = {};

export function apply(
  state: Projection,
  event: MembershipEventV1,
): Projection {
  switch (event.type) {
    case "MembershipOpened.v1":
      return { ...state, [event.payload.membershipId]: { ... } };
    default:
      return state;
  }
}
```

**Why to use it.** Pure fold function — given the current projection state and one event, returns the new state. Keeping it pure makes it easy to test and reason about. The projector drives this function in a loop; the handler reads the resulting state.

---

### `projector.ts`

**Type:** Read model projector

**What it is.** `Projector` advances the `Projection` by processing new events from the event store in batches. It runs on a timer (`tick()` called from `main.ts`).

**Flow per tick:**
1. Load the current checkpoint from the store.
2. Load up to `batchSize` events from `checkpoint + 1`.
3. For each event: load current projection → `apply(current, event)` → save → advance checkpoint.
4. Bail out (silently) on any `GatewayFailure` so the tick is retried next interval.

**Architecture fit.** Application layer. Depends on `InMemoryProjectionStore` (for load/save/checkpoint) and `InMemoryEventStore` (for `loadFrom`). Decoupled from HTTP — it runs independently of any incoming request.

---

### `handler.ts`

**Type:** Query handler

**What it is.** `Handler` implements `HandleQuery<ListMembershipsQuery, Promise<MembershipSummary[] | GatewayFailure>>`. It loads the projection and filters by `status` if provided:

```ts
async handle(query): Promise<MembershipSummary[] | GatewayFailure> {
  const projection = await this.store.load();
  if (isFailure(projection)) return projection;
  return Object.values(projection).filter((m) =>
    query.payload.status ? m.status === query.payload.status : true,
  );
}
```

---

### `adapters/inbound/hono.ts`

**Type:** Inbound HTTP adapter (Hono) for query

**What it is.** `createListMembershipsInboundHonoAdapter(handler)` creates a Hono sub-router for `GET /memberships`.

- Validates the `status` query parameter with `sValidator("query", listMembershipsQueryPayload)`.
- Reads tracing headers (`X-Correlation-ID`, `X-Request-ID`).
- Constructs and dispatches the query.
- Maps responses: `GatewayFailure` → `503`; success → `200` with the array of summaries.

---

## Query: `getMembership` (stub)

### `queries.ts`, `projection.ts`, `projector.ts`, `handler.ts`, `adapters/inbound/http.ts`

**Status.** All files are empty stubs. When implemented, this query will return a single membership by id, likely projecting a richer state than `MembershipSummary`.

---

## Patterns and Conventions Summary

| Pattern | Where it appears |
|---------|-----------------|
| Zod value objects with `.brand<"T">()` | `core/domain/*.ts` |
| Stream keys as concurrency fences | `decide.ts`, `repository.ts`, `createStreamKey.ts` |
| `Decision<TEvent, TRejection>` discriminated union | `decide.ts`, `decision.ts`, `handler.ts` |
| `EvaluateCandidate` specifications, each with its rejection | `specifications/*.ts`, `specifications/*.rejection.ts` |
| `GatewayFailure` returned instead of thrown | all handlers, repos, projectors |
| Outbox for bad outcomes (rejection, failure, invalid) | `InMemoryOutbox`, inbound adapters |
| Policy = inbound adapter + handler + outbound adapter, no events | `useCases/policies/*` |
| Checkpoint-based event-store subscription | `CheckpointStore.InMemory`, `sendVerificationEmail/adapters/inbound/eventStore.ts` |
| Checkpoint-based projector | `ProjectionStore.InMemory`, `projector.ts` |
| Inbound adapter = validator + command factory + HTTP mapping | `adapters/inbound/hono.ts` |
| Command payload schema reused in HTTP schema | `schema.ts` (omit server-side fields) |
