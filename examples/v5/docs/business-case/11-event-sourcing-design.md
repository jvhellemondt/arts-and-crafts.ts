# Session 11: Event Sourcing Design Output

## Purpose

Specify the event sourcing design for the Membership bounded context in enough detail to drive implementation. Define the Decider pattern, state machine transitions, event schema strategy, policy pattern, and projection approach.

## Participants

- **Tech Lead**
- **Platform Architect**

## Key Discoveries

- The **Decider pattern** (`decide` + `evolve` as pure functions) maps perfectly to the Membership aggregate because membership state is fully determined by its event history. There is no external state that `decide` needs to inspect — all state is derived from previous events.
- **Side effects are policies, not decisions**. Sending an email is something that *should happen* as a consequence of a decision, not a fact about the domain. `decide` returns only events (or a rejection); a policy subscribes to the `EventStore` and reacts to `MembershipOpened` by calling the email service. Only accepted decisions go into the event store — a rejection, a failed side effect or invalid input is staged in an outcome outbox instead. This keeps the event store clean and makes the aggregate behaviour fully deterministic in tests.
- **Event versioning under `v1/`** is a forward-thinking decision. The first version of every event is `v1`. If the schema changes incompatibly in future, a `v2` variant is introduced with a registered upcaster. This avoids big-bang migrations.
- **Projectors** are separate from the aggregate. They subscribe to domain events and maintain read models. The aggregate has no knowledge of projections; projections have no write authority.

## Artefacts

### Decider Pattern

```typescript
type Decision<Event, Rejection> =
  | { accepted: true; events: [Event, ...Event[]] }
  | { accepted: false; rejection: Rejection }

type Decide<Command, State, Event, Rejection> =
  (command: Command, state: State) => Decision<Event, Rejection>

type Evolve<State, Event> =
  (state: State, event: Event) => State
```

The `decide` function:
- Takes the current command and the current aggregate state
- Checks preconditions (specifications) against the state
- Returns either an accepted decision with its events or a rejected one with its rejection
- Has **no I/O** — no async, no database calls, no side effects

The `evolve` function:
- Takes the current state and a single event
- Returns the next state
- Is a pure fold: `events.reduce(evolve, initialState)`
- Has **no I/O**

```mermaid
flowchart TD
    CMD[/Command/] --> HANDLER[Command Handler]
    EVS_R[(Event Store)] -->|load events\n+ fold over evolve| STATE[/Current State/]
    STATE --> DECIDE["decide(command, state)"]
    HANDLER --> DECIDE

    DECIDE -->|accepted: events, appended by the handler| EVS_W[(Event Store)]
    DECIDE -->|rejected: rejection, returned| ADAPTER_IN[Inbound Adapter]
    ADAPTER_IN -->|stage| OUTBOX[(Outcome Outbox)]

    EVS_W -->|subscription + checkpoint| POLICY[Policy]
    POLICY --> ADAPTER[Outbound Adapter]
    ADAPTER --> EXT[/External Service/]
    POLICY -->|failure| OUTBOX

    EVS_W --> PROJ[Projector]
    PROJ --> RM[(Read Model)]
```

### Membership State Machine

```typescript
type MembershipState =
  | { status: 'initial'; id: MembershipId }
  | { status: 'open';
      id: MembershipId;
      name: Name;
      email: Email;
      address?: Address;
      emailVerifiedAt?: SignedAt;
      tosAccepted?: TosAcceptance }
  | { status: 'active';
      id: MembershipId;
      name: Name;
      email: Email;
      address?: Address }
  | { status: 'suspended';
      id: MembershipId;
      name: Name;
      email: Email;
      suspendedAt: SignedAt;
      reason: SuspensionReason }
  | { status: 'closed'; id: MembershipId }
```

### `evolve` Transitions

| Current state | Event | Next state |
|---------------|-------|-----------|
| `initial` | `MembershipOpened` | `open` (name, email set) |
| `open` | `EmailVerified` | `open` (`emailVerifiedAt` set) |
| `open` | `EmailVerificationInvalidated` | `open` (`emailVerifiedAt` cleared) |
| `open` | `TermsOfServiceAccepted` | `open` (`tosAccepted` set) |
| `open` | `MembershipActivated` | `active` |
| `open` | `EmailChanged` | `open` (email updated, `emailVerifiedAt` cleared) |
| `open` | `AddressChanged` | `open` (address updated) |
| `open` | `MembershipClosed` | `closed` |
| `active` | `EmailChanged` | `active` (email updated, `emailVerifiedAt` concept not in active state — the `SendVerificationEmail` policy reacts to it) |
| `active` | `AddressChanged` | `active` (address updated) |
| `active` | `MembershipRenewed` | `active` (no state change — renewal is a historical marker) |
| `active` | `MembershipSuspended` | `suspended` (suspendedAt, reason set) |
| `active` | `MembershipClosed` | `closed` |
| `suspended` | `MemberReinstated` | `active` |
| `suspended` | `MembershipClosed` | `closed` |

### Event Schema Strategy

Events are defined under `core/events/v1/`. Each event is a plain TypeScript type with a discriminant `type` field:

```typescript
// core/events/v1/membershipOpened.ts
type MembershipOpened = {
  type: 'MembershipOpened'
  membershipId: MembershipId
  name: Name
  email: Email
  verificationToken: VerificationToken
  openedAt: SignedAt
}
```

**Versioning rules:**
- New optional fields: add to existing `v1` type (backward compatible)
- New required fields or removed fields: create `v2` type; register an upcaster that transforms `v1` → `v2` on read
- Upcasters live in `core/events/upcasters/`
- The event store always persists the version the event was written with; the aggregate always sees the latest version

### Policies

Policies live under `useCases/policies/<name>/`. A policy is an inbound adapter (an event-store subscription with its own checkpoint, or a webhook), a handler and an outbound adapter. It decides nothing and appends nothing to the event store:

```typescript
// useCases/policies/sendVerificationEmail/handler.ts
const sendVerificationEmail = (event: MembershipOpened, eventId: EventId) =>
  email.send({ to: event.email, verificationToken: event.verificationToken, idempotencyKey: eventId })
```

The subscription advances its checkpoint only after the side effect succeeded, so a failure is retried on the next tick; the event's id as idempotency key keeps a retry from sending twice. The email service's own delivery and bounce reports are the record of what was sent — a bounce comes back through a webhook policy and is staged in the outbox as a failure.

### Command Handler Flow

```
1. Receive command (from HTTP adapter or command bus)
2. Load aggregate state: fold events from EventStore over evolve
3. Call decide(command, state)
4. Accepted: append its events to the EventStore through the repository
   Rejected: write nothing
5. Return the decision to the caller; the inbound adapter stages a rejection
   in the outcome outbox
6. Policy subscriptions (async): read new events from the EventStore → side effect via an outbound adapter
```

### Projection Strategy

Each query use case has a dedicated projector:

| Projector | Subscribes to | Maintains |
|-----------|--------------|-----------|
| `GetMembershipProjector` | All Membership events | `MemberDetail` (single-member view) |
| `ListMembershipsProjector` | `MembershipOpened`, `MembershipActivated`, `MembershipClosed`, `MembershipSuspended` | `MemberList` (paginated admin view) |
| `PendingActivationsProjector` | `MembershipOpened`, `EmailVerified`, `TermsOfServiceAccepted`, `MembershipActivated` | `PendingActivations` (funnel view) |

Projections are rebuilt by replaying the event store from position 0. In production, projectors maintain a checkpoint and process only new events.

### Testing Strategy

The Decider functions (`decide` + `evolve`) are tested as pure functions with no infrastructure:

```typescript
// Given
const state = evolve(initialState, membershipOpened)
// When
const result = decide(activateMembershipCommand, state)
// Then
expect(result).toEqual({ accepted: true, events: [membershipActivated] })
```

The `ScenarioTest` helper from the library wraps this pattern:

```typescript
await scenario
  .given(membershipOpened, emailVerified, termsOfServiceAccepted)
  .when(activateMembershipCommand)
  .then([membershipActivated])
```

## Contested Areas & Alternatives Considered

| Area | Alternative A | Alternative B | Decision |
|------|--------------|--------------|---------|
| Side-effect requests in the event store | Store `EmailVerificationRequested` as a first-class event | React to `MembershipOpened` with a policy | **Policy** — a request is not a fact; storing it in the event store conflates a request with an outcome |
| Recording a sent email | `VerificationEmailSent` domain event | The email service's delivery report | **Delivery report** — there is nothing to decide, so there is no event; the provider's report is the record |
| State machine location | State machine in aggregate class | State machine as a plain TypeScript type + functions | **Plain type + functions** — the Decider pattern requires pure functions; classes with methods add accidental complexity |
| Verification token in state | Store token in aggregate state | Derive token from a deterministic function of event data | **Store in state** — token must be validated against what was issued; derivation would require the exact same inputs to be reproducible |
| `evolve` on projection events | Projections use the same `evolve` | Projections have their own fold logic | **Own fold logic** — projections are optimised for reads and may aggregate across many events; conflating them with the write-side evolve creates coupling |

## What This Led To

With the event sourcing design formalised, the team pivoted to writing executable BDD scenarios that would drive implementation. See `12-bdd-pivot.md`.
