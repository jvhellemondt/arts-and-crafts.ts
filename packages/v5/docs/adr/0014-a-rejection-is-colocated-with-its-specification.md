# ADR-0014: A Rejection Is Colocated With Its Specification

**Date:** 2026-12-19
**Status:** Accepted
**Context:** v5 command use cases (`examples/v5`)

## Context

A decider checks each business rule with a specification (ADR-0003): an
`EvaluateCandidate<T>` whose `isSatisfiedBy(candidate)` answers yes or no. When
it answers no, the decider returns a rejection (ADR-0009), and for a given
specification it is always the same one: `MembershipDoesNotAlreadyExist` not
being satisfied always means `MembershipAlreadyExists`.

With the specifications in a use case's `specifications/` folder and the
rejections in its `rejections/` folder, that pairing shows only in the decider,
and reading or changing a rule means finding both.

## Decision

**1. The rejection sits next to its specification.** Each specification has a
sibling `<Specification>.rejection.ts` that declares the rejection the decider
returns when the specification is not satisfied. A use case has no
`rejections/` folder.

```
useCases/commands/openMembership/specifications/
  MembershipDoesNotAlreadyExist.ts             the rule
  MembershipDoesNotAlreadyExist.rejection.ts   MembershipAlreadyExists
  MembershipDoesNotAlreadyExist.test.ts
```

**2. The specification does not import its rejection.** It stays a predicate
over the candidate and knows nothing about the outcome.

```ts
export class MembershipDoesNotAlreadyExist implements EvaluateCandidate<DecisionState> {
  isSatisfiedBy(candidate: DecisionState): boolean {
    return candidate.status === "initial";
  }
}
```

**3. The decider pairs them.** It evaluates the specification and, when it is
not satisfied, returns the colocated rejection with the command's metadata. The
use case's decision type names the rejection, so the decider's return value is
checked against it.

```ts
// decision.ts
import type { Decision as DecisionOf } from "@arts-and-crafts/v5/useCases/command/shapes";

export type Decision = DecisionOf<MembershipOpenedV1, MembershipAlreadyExists>;

// decide.ts
if (!new MembershipDoesNotAlreadyExist().isSatisfiedBy(state)) {
  return {
    accepted: false,
    rejection: {
      kind: "rejection",
      code: "MEMBERSHIP_ALREADY_EXISTS",
      reason: "Membership already exists",
      metadata: { ...command.metadata, causationId: command.id },
    },
  };
}
```

## Rationale

- **One rule, one "no".** A specification always has that one rejection, so
  they belong together. Reading the rule shows what the decider answers when it
  fails, and renaming or removing one puts the other in front of you.
- **Colocation is not coupling.** The files sit together, but the dependencies
  run from the decider to the specification and from the decision type to the
  rejection, never from the specification to the rejection.
- **The specification stays a predicate.** `isSatisfiedBy` sees only the
  candidate. The rejection carries the command's metadata (ADR-0009), which the
  specification never sees, and a specification that built outcomes could no
  longer be tested as a plain yes or no.
- **Turning a "no" into a rejection is the decision.** That belongs in the
  decider, which already has the command.

## Consequences

### Positive

- A rule and its rejection are reviewed and changed together.
- A use case folder lists one thing per rule instead of two folders to keep in
  step.

### Negative

- Nothing in the types ties a specification to its rejection. The pairing is by
  file name and in the decider, so only review catches a decider that answers a
  specification with another rejection.
- A rejection shared by two specifications would have no single home. None is
  shared today.

## Alternatives Considered

### Alternative 1: A `rejections/` folder next to `specifications/`

**Rejected because:** the pairing shows only in the decider, so a rule and its
"no" are read and changed apart.

### Alternative 2: The specification returns or imports its rejection

`isSatisfiedBy` returns the rejection, or a `Result`, or the specification
exposes the rejection as a property.

**Rejected because:** the specification would need the command's metadata to
build the rejection, and it would stop being a plain predicate.
`EvaluateCandidate` stays a yes or no.

### Alternative 3: The rejection in the specification's file

**Rejected because:** the specification's module would declare the rejection,
so everything that needs the rejection type, such as the decision type, depends
on the specification's module. A sibling file keeps them adjacent without that.

### Alternative 4: A folder per specification

`specifications/MembershipDoesNotAlreadyExist/specification.ts` and
`rejection.ts`.

**Rejected because:** it adds a folder level for every rule. The
`.rejection.ts` suffix keeps the pair adjacent in the listing, the way a
`.test.ts` sits next to what it tests.

## References

- ADR-0001: Modular Functional-Core / Imperative-Shell Folder Structure
- ADR-0003: Command Handling — Pure Decider, Specifications, and Decision
- ADR-0009: Outcome Taxonomy — Rejection / Failure / Invalid Share an `Outcome` Base
- `examples/v5/modules/membership/useCases/commands/openMembership/specifications/MembershipDoesNotAlreadyExist.ts`
- `examples/v5/modules/membership/useCases/commands/openMembership/specifications/MembershipDoesNotAlreadyExist.rejection.ts`
- `examples/v5/modules/membership/useCases/commands/openMembership/decide.ts`
