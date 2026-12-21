# Rule: Leave the Use Case's Name Off Its Parts

**Applies to:** use cases in `examples/v5`

## Rule

Inside a use case's folder, name each part for what it is, not for the use
case:

| File                         | Export       |
| ---------------------------- | ------------ |
| `decide.ts`                  | `decide`     |
| `evolve.ts`                  | `evolve`     |
| `decision.ts`                | `Decision`   |
| `handler.ts`                 | `Handler`    |
| `repository.ts`              | `Repository` |
| `projection.ts`              | `Projection` |
| `projector.ts`               | `Projector`  |
| `adapters/inbound/schema.ts` | `schema`     |

Two kinds of name keep the use case's name:

- The command or query, such as `OpenMembershipCommand`: it is the use case's
  name in the domain, and events carry it as their `commandType`.
- An inbound adapter's factory, such as `createOpenMembershipHonoHandler`: the
  shell imports the factories of every use case side by side.

## Why

The use case's folder already names them, so a prefix says it twice. Inside the
folder the plain names are enough. Outside it, the name comes back where it is
needed:

- Code outside the use case, such as the shell, imports a part under an alias
  that names the use case, as in `Projector as ListMembershipsProjector`.
- Text that covers several use cases names the use case with the part, as in
  "openMembership's `Handler`".
- When a part's name is also a library type the file needs, the file imports
  the library type under an alias, as `decision.ts` imports `Decision as
  DecisionOf`.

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
