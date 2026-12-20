# Command idempotency and architecture docs

For commands, the client sends the command id (`X-Command-ID`), and the same id
on every retry. The inbound adapter checks the event store for events already
recorded for that command id, and answers from them instead of handling the
command again.

Start an architecture docs folder (`packages/v5/docs/architecture/`) that keeps
an ongoing record of architecture choices, as very simple numbered lists of one
or two sentences each. The first document is event sourcing: storing events
also stores their metadata, and that metadata is what lets a command be
recognised as already handled.

Record the decision as an ADR, and update the use case docs and the README's
example request.
