# Event sourcing

1. We store what happened as events, not the current state. A decision rebuilds the state it needs by folding the events it loads.
2. Events are never changed or deleted. The event store is the record of everything the system has done.
3. An event names the concerns it is about, such as `Membership#<id>` or `EmailRegistration#<email>`. A decision loads by concern, and the append fails if any concern it read has moved on ([ADR-0013](../adr/0013-append-guards-a-dynamic-consistency-boundary.md)).
4. Every event also stores its metadata: the `commandId` of the command that caused it, and the request's `correlationId` and `causationId`. This shows why an event happened, not only what happened.
5. Because the command id is stored with its events, we can tell whether a command was already handled. The client chooses the command id and sends the same one on a retry ([ADR-0016](../adr/0016-a-command-is-idempotent-by-its-client-chosen-id.md)).
6. The inbound adapter looks up `Command#<commandId>` before it handles the command. If there are events, it answers from them instead of deciding again.
7. The append guards `Command#<commandId>` at version `0`, so two concurrent attempts of the same command are never both recorded.
8. When an append fails because a concern the decision read moved on, the command handler loads and decides once more. When the command's own concern moved on, the command was recorded meanwhile, so it does not decide again.
9. Only accepted decisions become events. Rejections, failures and invalid requests are staged in the outbox, a rejection once per command id ([ADR-0005](../adr/0005-policies-and-the-outcome-outbox.md)).
10. An app can publish outcomes best effort on an event bus instead of an outbox, as long as nothing depends on them arriving. Once something does, the outcome needs durable delivery through an outbox with a relay ([ADR-0005](../adr/0005-policies-and-the-outcome-outbox.md)).
