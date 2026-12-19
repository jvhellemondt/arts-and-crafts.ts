# Rule: Edit ADRs in Place

**Applies to:** `packages/v5/docs/adr`

## Rule

When a decision changes, edit its ADR so it reads as the current decision.
Don't add revision notes, "revised" or "rewritten" dates, or wording about an
earlier version of the ADR. A design that was replaced goes under
"Alternatives Considered", as an alternative with the reason it is rejected.

## Why

v5 is a library still taking shape. Its ADRs say how it works now, and git
keeps the history of how they got there. Revision notes pile up on top of the
decision and make it harder to read.

## Example

Before:

```md
**Date:** 2026-07-18 (revised 2026-12-19)

> **Revised 2026-12-19.** The `Outcome` base first carried no `kind`. It now
> carries the union of the three tags, which each variant narrows.
```

After:

```md
**Date:** 2026-07-18
```

The Decision section shows `Outcome` with its `kind`, as if it always had one.
