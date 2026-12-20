# Rule: Name a Use Case's Decider `decide` and `evolve`

**Applies to:** use cases in `examples/v5`

## Rule

A command use case's `decide.ts` exports `decide`, and its `evolve.ts` exports
`evolve`. Don't add the use case's name to them.

## Why

The use case's folder already says which decider they belong to, and only its
own handler and repository import them, from `./decide.ts` and `./evolve.ts`.
The plain names say which half of the decider each one is, the way the Decider
pattern names them. Code that needs the deciders of two use cases imports them
under aliases.

## Example

Before:

```ts
export function decideOpenMembership(
  state: DecisionState,
  command: OpenMembershipCommand,
): OpenMembershipDecision {
```

After:

```ts
export function decide(
  state: DecisionState,
  command: OpenMembershipCommand,
): OpenMembershipDecision {
```
