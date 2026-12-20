# Rule: Leave the Use Case's Name Off Its Parts

**Applies to:** use cases in `examples/v5`

## Rule

Inside a use case's folder, name each part for what it is, not for the use
case:

| File                         | Export       |
| ---------------------------- | ------------ |
| `decide.ts`                  | `decide`     |
| `evolve.ts`                  | `evolve`     |
| `handler.ts`                 | `Handler`    |
| `repository.ts`              | `Repository` |
| `adapters/inbound/schema.ts` | `schema`     |

## Why

The use case's folder already names them, so a prefix says it twice. Only the
use case's own files import them. Code that needs the parts of two use cases
imports them under aliases, and text that covers several use cases names the
use case with the part, as in "openMembership's `Handler`".

## Example

Before:

```ts
import { OpenMembershipHandler } from "../../handler.ts";
import { OpenMembershipRepository } from "../../repository.ts";
import { openMembershipSchema } from "./schema.ts";
```

After:

```ts
import { Handler } from "../../handler.ts";
import { Repository } from "../../repository.ts";
import { schema } from "./schema.ts";
```
