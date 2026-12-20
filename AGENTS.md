# copilot-instructions.md

This file provides guidance to Github CoPilot when working with code in this repository.

## Commands

This is a pnpm workspace. Run from the repository root:

```bash
pnpm install                      # Install dependencies
pnpm run build                    # Build all packages (runs in each workspace)
pnpm run lint                     # Lint all packages
pnpm run lint:fix                 # Auto-fix lint issues
pnpm run typecheck                # Type-check all packages
pnpm run coverage                 # Run tests with coverage for all packages
pnpm run check-exports            # Validate package exports with attw
```

Run commands scoped to a single package (e.g., v3):

```bash
cd packages/v3
pnpm run test                     # Run tests once
pnpm run test:watch               # Run tests in watch mode with coverage
pnpm run coverage                 # Run tests with full coverage report
pnpm run build                    # Build this package only
```

Run a single test file:

```bash
cd packages/v4
pnpm run test src/path/to/file.test.ts
```

Coverage thresholds are enforced at 100% (lines, statements, functions, branches).

## Architecture

This is a TypeScript library (`@arts-n-crafts/ts`) providing building blocks for **CQRS**, **DDD**, and **Event Sourcing** architectures. It ships three versioned packages under `packages/v3/`, `packages/v4/`, and `packages/v5/`, each with the same layered structure (v3/v4) or an equivalent module-based structure (v5). The v5 example app is a separate workspace package at `examples/v5`, depending on `packages/v5` via `workspace:*`.

### Layer Structure

Each package under `packages/vN/src/` has three layers:

- **`core/`** — CQRS primitives: `Command`, `Query`, `CommandHandler`, `QueryHandler`, `EventHandler`, and factory utilities (`createCommand`, `createQuery`)
- **`domain/`** — DDD building blocks: `AggregateRoot`, `DomainEvent`, `Repository`, `Decider` (functional event sourcing), and `Specification` (composable query predicates with `.and()/.or()/.not()`)
- **`infrastructure/`** — Concrete implementations: `CommandBus`, `QueryBus`, `EventBus`, `EventStore`, `Database`, `Outbox`/`OutboxWorker`, `Repository`, and `ScenarioTest`

### Two Implementation Styles

Each infrastructure component has two implementations:
- **`Simple*`** — Returns plain `Promise<void>` or `Promise<T>`
- **`Resulted*`** — Returns `Result<T, E>` from `oxide.ts` for typed error handling without exceptions

### Key Patterns

**Decider** (functional event sourcing): Pure functions `decide(command, state) → events[]` and `evolve(state, event) → state` instead of OOP aggregates.

**Specification**: Composable predicates that serialize to `QueryNode` trees for database translation. Implementations go in `domain/Specification/implementations/`.

**Outbox Pattern**: `InMemoryOutbox` + `GenericOutboxWorker` for reliable at-least-once event delivery.

**IntegrationEvent vs DomainEvent**: `DomainEvent` has `source: 'internal'`, `IntegrationEvent` has `source: 'external'`. Use `ExternalEvent` for events received from outside the system.

**ScenarioTest**: BDD-style test helper for event-sourced aggregates:
```typescript
await scenario.given(...pastEvents).when(command).then(expectedEvents)
```

### Exports

The root `package.json` exports:
- `.` and `./v3` → `packages/v3/dist/`
- `./v4` → `packages/v4/dist/`
- `./v5/module/...` → `packages/v5/dist/...` (per-layer subpaths)
- `./v5-utils/module/...` → `packages/v5-utils/dist/...` (`core`, `adapters/inbound`, `adapters/outbound`; needs the optional `zod`/`neverthrow` peers)

Each package is bundled with `tsup` producing both ESM (`.js`) and CJS (`.cjs`) with source maps and type declarations.

### Tooling

- **ESLint**: `@antfu/eslint-config` with flat config (`eslint.config.mjs`). Method signatures must use method style (`method()` not `method: () =>`).
- **Commits**: Conventional commits enforced by `commitlint` + Husky. Use `pnpm run commit` for interactive commit via `commitizen`.
- **Release**: the `Release` workflow (`.github/workflows/release.yaml`, manual dispatch on `main`) runs `release-it` with `@release-it/conventional-changelog` for the chosen `bump` (`rc`, `patch`/`minor`/`major`, `prepatch`/`preminor`/`premajor`), then stages the version on npm with trusted publishing (`pnpm stage publish`: `next` for pre-releases, `latest` otherwise). A maintainer approves the staged version with 2FA before it goes live.


## Rule: always use qmd before reading files

Before reading files or exploring directories, always use qmd to search for information in local projects.

Available tools:

- `qmd search “query”` — fast keyword search (BM25)

- `qmd query “query”` — hybrid search with reranking (best quality)

- `qmd vsearch “query”` — semantic vector search

- `qmd get <file>` — retrieve a specific document

Use qmd search for quick lookups and qmd query for complex questions.

Use Read/Glob only if qmd doesn’t return enough results.

## Rule: after completing a plan run checks

Run the checks:

- pnpm run lint:fix                 # Auto-fix lint issues
- pnpm run typecheck                # Type-check all packages
- pnpm run coverage                 # Run tests with coverage for all packages
- pnpm run check-exports            # Validate package exports with attw

## Rule: use Context7 for update to date documentation

Always use Context7 MCP when I need library/API documentation, code generation, setup or configuration steps without me having to explicitly ask.

## Rule: use Copilots instructions for code generation

When generating code, always follow the instructions in .github/copilot-instructions.md to ensure consistency with project conventions and tooling.

## Rule: store prompts in .github/prompts

Store all prompts in .github/prompts/ with descriptive filenames. This keeps the repository organized and allows for easy reference and reuse of prompts.

## Rule: use ADRs for architectural decisions

Document all significant architectural decisions in the ADR folder of the version they belong to. This provides context and rationale for future maintainers and helps track the evolution of the codebase. There is no root `docs/adr/`.

- **v5** — `packages/v5/docs/adr/`, using the MADR template in `0000-madr-template-for-adr.md`. Decisions for the v5 add-on packages (`packages/v5-utils`, `packages/v5-hono`, `packages/v5-aws`) and `examples/v5` go here too.
- **v4** — `packages/v4/docs/adr/`, using the format described in its `README.md`.
- **v3** — has no ADR folder yet.

Each folder numbers its ADRs on its own, and each has a `README.md` index to update when an ADR is added or renamed.

## Rule: keep the v5 architecture docs up to date

`packages/v5/docs/architecture/` records the v5 architecture choices as short
numbered lists, one or two sentences per point, one document per topic. When a
change affects one of those choices, edit its point in place, or add a point or
document and list it in the folder's `README.md`. Link the ADR where a choice
needed weighing.

## Rule: check v5 rules before working on v5

Before making changes in `packages/v5` or `examples/v5`, read
`packages/v5/docs/rules/README.md` and follow any rule that applies. These
are narrower, binding conventions than an ADR (no alternatives/tradeoffs to
weigh) — e.g. never use neverthrow's `_unsafeUnwrap()`/`_unsafeUnwrapErr()`
in tests. When a new convention comes up in review that should apply
consistently going forward, add it there rather than only fixing the one
line it was raised on.

## Rule: keep Node and pnpm on latest LTS

With every iteration, check whether Node and pnpm are on the latest LTS release (`.nvmrc`, the `engines`/`packageManager` fields in the root `package.json`, and `.github/workflows/onPush.yaml`). If a patch or minor update is available, apply it directly. If a new major LTS version is available, confirm with the user before upgrading. Ship these bumps as their own commit, separate from other changes (e.g. `chore: update Node/pnpm to vX.Y.Z`).