# Outcomes on an event bus

The example stages outcomes in an outbox; another app communicates them best
effort on an event bus. Record in ADR-0005 that an event bus behind
`StageOutcomes` is a valid alternative while nothing depends on an outcome
arriving, and that durable delivery is needed once something does. Add a
matching point to the architecture docs.
