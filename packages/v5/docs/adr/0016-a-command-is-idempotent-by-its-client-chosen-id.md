# ADR-0016: A Command Is Idempotent by Its Client-Chosen Id

**Date:** 2026-12-20
**Status:** Accepted
**Context:** v5 command handling (`packages/v5-hono`, `packages/v5-aws`, `examples/v5`)

## Context

A client that sends a command and gets no answer (a timeout, a dropped
connection, a `503`) can only retry. Before this decision, every request got
a new command id, and openMembership got a new membership id too. A retry was
a new command: after a `503` it opened a second membership, and after a lost
`202` it got `409` for its own email.

The event store already keeps what is needed to recognise a repeat. Every
event carries the `commandId` of the command that caused it (`DomainEvent`).
What was missing was a command id the client controls, and a way to find a
command's events.

## Decision

- **The client chooses the command id** and sends it in the `X-Command-ID`
  header. It sends the same id when it retries. `commandIdFromHeaders` in
  `@arts-and-crafts/v5-hono` and `@arts-and-crafts/v5-aws` reads it. The header
  is required: if it is absent or empty, the result is `Invalid` `NO_COMMAND_ID`
  and the request gets `400`.
- **The command id becomes a concern.** The decider tags every event it
  decides with `Command#<commandId>` (`commandConcern`, `examples/v5/shared/utils`),
  next to its domain concerns.
- **The inbound adapter looks the command up first.** After it has read the
  command id and the body, it loads `Command#<commandId>` with
  `loadRecordedCommand`. If events come back, the command was already
  recorded: the adapter answers from those events (openMembership: `202` with
  the recorded membership id) without running the handler again. Otherwise it
  handles the command as usual.
- **The append guards the command concern at version `0`.** The repository
  appends with the versions it loaded plus `{ "Command#<commandId>": 0 }`
  (ADR-0013). If two attempts of
  the same command both miss the lookup, only one append lands. The other gets
  `CONCURRENCY_CONFLICT` and answers `503`, and its next retry finds the
  recorded events.

## Rationale

- **Only the client knows that two requests are the same command.** An id
  minted on the server is new for every request, so it can never match a
  retry.
- **The event store is the record of what happened.** Looking a command up in
  it needs no extra table that has to stay in step with the events: the
  command was handled exactly when its events were appended.
- **A concern reuses what the store already does.** `load(concerns)` and
  per-concern version guards (ADR-0013) are enough for the lookup and for the
  race, so no event store capability is added.
- **A repeat gets the original answer.** Answering the retry with what was
  recorded makes it indistinguishable from the first answer, which is what the
  client was waiting for.

## Consequences

### Positive

- Clients can retry a command any number of times. It is recorded at most
  once, and every retry after it was recorded gets the same answer.
- Concurrent attempts of the same command are safe, not just sequential ones.
- A rejected command records no events, so a retry runs the decider again and
  gets the same `409`. The outbox stages a rejection once per command id
  (ADR-0005), so the retry stages nothing new.

### Negative

- Every client has to send `X-Command-ID`. A request without it is refused.
- A command id that is reused with a different body gets the recorded answer.
  The body of the retry is parsed but not compared.
- The race-losing attempt answers `503`, not the recorded answer. The client
  gets the recorded answer on its next retry.

## Alternatives Considered

- **Look up `causationId` in the event metadata**: the causation id is the id
  of whatever caused the request, which the client does not have to send, and
  the store cannot load events by metadata. The `commandId` already on every
  event names the command itself.
- **An idempotency table keyed by command id, holding the response**: it
  handles rejections too, but it is a second record that has to be written in
  the same transaction as the events.
- **An optional header with a server-generated fallback**, like
  `X-Correlation-ID`: requests without it would silently lose idempotency.
- **Check in the command handler instead of the adapter**: the answer to a
  repeat is a response (`202` and the recorded id), which only the adapter
  builds.

## References

- `packages/v5-hono/src/commandIdFromHeaders.ts`
- `packages/v5-aws/src/commandIdFromHeaders.ts`
- `examples/v5/shared/utils/commandConcern.ts`
- `examples/v5/shared/adapters/inbound/loadRecordedCommand.ts`
- `examples/v5/modules/membership/useCases/commands/openMembership/adapters/inbound/hono.ts`
- `examples/v5/modules/membership/useCases/commands/openMembership/repository.ts`
- ADR-0013: Append Guards a Dynamic Consistency Boundary via Per-Concern Versions
- [Architecture: event sourcing](../architecture/01-event-sourcing.md)
