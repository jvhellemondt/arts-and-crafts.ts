# Membership

The Membership bounded context: the record of who a member is and where their
membership is in its lifecycle.

## Docs

- [Architecture](docs/README.md): the context's purpose and language, its
  neighbours, containers and deployment, and an index of its use cases.
- Each use case has its page in its own `docs/` folder, such as
  [openMembership](useCases/commands/openMembership/docs/README.md).

## Layout

| Folder                            | Holds                                                                                                                                   |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `core/domain/`                    | The value types: name, email, address, membership status, terms of service acceptance, verification token.                              |
| `core/events/`                    | The domain events, one file per event and version.                                                                                      |
| `core/anchors.ts`                 | The anchors that concerns are written with: `Membership`, `EmailRegistration`.                                                          |
| `useCases/commands/<useCase>/`    | A command: its command, decision state, evolve, decide, specifications with their rejections, handler, repository and inbound adapters. |
| `useCases/queries/<useCase>/`     | A query: its query, projection, projector, handler and inbound adapters.                                                                |
| `useCases/policies/<useCase>/`    | A policy: its handler and inbound adapter.                                                                                              |
| `useCases/<kind>/<useCase>/docs/` | The use case's page and its diagrams.                                                                                                   |
| `docs/`                           | The context's architecture docs and their diagrams.                                                                                     |
| `__tests__/`                      | Feature files and step definitions, not written yet.                                                                                    |

Tests sit next to the code they test. To run the context's tests, from
`examples/v5`:

```bash
pnpm run test modules/membership
```

## Diagrams

The C4 and AWS diagrams are PlantUML: a `.puml` source with its rendered `.svg`
committed beside it. After changing a source, render it again from its folder:

```bash
plantuml -tsvg <diagram>.puml
```

The event models and sequences are Mermaid, written in the pages.
