# Membership

The Membership bounded context: the record of who a member is and where their
membership is in its lifecycle.

## Docs

The context's architecture docs are in the example's docs folder, under
`docs/modules/membership/`:

- [Architecture](../../docs/modules/membership/README.md): the context's
  purpose and language, its neighbours, containers and deployment, and an
  index of its use cases.
- A page per use case, at the use case's path, such as
  [openMembership](../../docs/modules/membership/useCases/commands/openMembership/README.md).

## Layout

| Folder                         | Holds                                                                                                                                   |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `core/domain/`                 | The value types: name, email, address, membership status, terms of service acceptance, verification token.                              |
| `core/events/`                 | The domain events, one file per event and version.                                                                                      |
| `core/anchors.ts`              | The anchors that concerns are written with: `Membership`, `EmailRegistration`.                                                          |
| `useCases/commands/<useCase>/` | A command: its command, decision state, evolve, decide, specifications with their rejections, handler, repository and inbound adapters. |
| `useCases/queries/<useCase>/`  | A query: its query, projection, projector, handler and inbound adapters.                                                                |
| `useCases/policies/<useCase>/` | A policy: its handler and inbound adapter.                                                                                              |
| `__tests__/`                   | Feature files and step definitions, not written yet.                                                                                    |

Tests sit next to the code they test. To run the context's tests, from
`examples/v5`:

```bash
pnpm run test modules/membership
```

## Diagrams

Each diagram is a source with its rendered `.svg` committed beside it in the
docs, so it looks the same on github.com, in the GitHub app and in any Markdown
viewer. The C4 and AWS diagrams are PlantUML (`.puml`). The event models and
sequences are Mermaid (`.mmd`), rendered with the example's Mermaid config.
After changing a source, render it again from `examples/v5`:

```bash
plantuml -tsvg docs/modules/membership/<diagram>.puml
npx -p @mermaid-js/mermaid-cli@12 mmdc -c docs/mermaid.json -b white \
  -i docs/modules/membership/<diagram>.mmd -o docs/modules/membership/<diagram>.svg
```

`<diagram>` is the source's path under `docs/modules/membership/`, such as
`useCases/commands/openMembership/sequence`.
