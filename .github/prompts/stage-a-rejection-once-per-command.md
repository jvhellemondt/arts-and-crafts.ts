# Stage a rejection once per command

A retried command that is rejected again is decided again and gets the same
`409`, but its rejection was staged in the outbox on every attempt. Stage a
rejection once per cause (the command id) instead, keeping failures and invalid
requests staged on every attempt. Update ADR-0005, ADR-0016, the architecture
docs and the openMembership docs.
