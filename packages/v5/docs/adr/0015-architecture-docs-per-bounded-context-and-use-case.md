# ADR-0015: Architecture Docs per Bounded Context and Use Case

**Date:** 2026-12-19
**Status:** Accepted
**Context:** architecture documentation of `examples/v5` modules

## Context

A reader who wants to understand one bounded context needs to know four
things:

- what the context does and who it talks to;
- what runs in it and on which resources;
- how each of its use cases works;
- which larger processes a use case takes part in.

Spread over general READMEs, component catalogues and decision records that
link to each other, that picture has to be put together by following links out
of the context and back.

This ADR is a guideline for how a bounded context and its use cases are
documented. It does not document any of them. A context gets its pages as the
guideline is applied to it, one use case at a time.

## Decision

### 1. Two kinds of page, in the example's `docs/` folder

Each module under `examples/v5/modules/` (ADR-0001) is one bounded context. Its
architecture docs live in the example's docs folder, under
`examples/v5/docs/modules/<context>/`, at the same paths as the code they
describe:

- **The bounded context page**, `docs/modules/<context>/README.md`, is the
  context's overview.
- **A use case page**,
  `docs/modules/<context>/useCases/<kind>/<useCase>/README.md`, is at its use
  case's path. `<kind>` is `commands`, `queries` or `policies`.

A page's diagrams sit beside it.

The module's root, `modules/<context>/`, keeps a `README.md` of its own: what
the module is, how its folders are laid out, and where its docs are.

The context page draws the context once, at C4 levels 1 and 2 plus its
deployment. A use case page zooms in to levels 3 and 4.

### 2. The bounded context page

```md
# <Context>

## Purpose and language
What the context is responsible for, and the terms it uses.

## Context
C4 context diagram: the bounded context as the system; the people, external
systems and neighbouring bounded contexts around it; what flows between them
(commands, queries, integration events, webhooks); and each relationship
(upstream or downstream, published language, anti-corruption layer).

## Containers
C4 container diagram: what runs and what stores data in the context (its APIs,
event store, outbox, read models, subscriptions) and how they talk.

## Deployment
The AWS resources each container runs on or stores its data in.

## Use cases
One line per use case, grouped by commands, queries and policies, each linking
to its page.
```

### 3. The use case page

```md
# <Use case>

## Overview
What triggers it, and what it produces.

## Process
Only when the use case is built to take part in a larger process (section 4).

## Event model
The use case's slice:
- a command is a state change: trigger → command → events;
- a query is a state view: events → read model → query;
- a policy is an automation: event → handler → side effect.

## Sequence
The flow through the inbound adapter, handler and ports, failure paths
included.

## Components and interfaces
C4 component diagram, and one row per port the use case depends on.

| Port | Implementation | Runs on |
| ---- | -------------- | ------- |

## Resources
The AWS resources the use case uses, and how: route, function, table and its
access pattern, queue, topic, email.

## Outcomes
| Outcome | Response | Staged | Retried |
| ------- | -------- | ------ | ------- |

## Rules and consistency
Commands only: each specification with its rejection, and the concerns the
decision reads and guards.

## Contracts
The request and command schema, the events produced or consumed with their
versions, the read model, integration events and external payloads.

## Delivery
Queries and policies only: checkpoint, idempotency key, retry.
```

A section that does not apply to a use case's kind is left out.

### 4. A process is shown where it is built

When a use case is built to take part in a larger process, its page has a
Process section: the event model of the whole process, with this use case's
slice marked. It is written when the use case is built. A use case that is not
built for a larger process has no Process section.

### 5. The pages are self-contained

A page links only to its own bounded context: its docs folder,
`docs/modules/<context>/`, and its module folder, `modules/<context>/`. It does
not link to decision records, shared code, the shell or other bounded
contexts. What a reader needs from them is stated on the page itself. Another
bounded context appears by name, with the contract between the two spelled out.

### 6. Mermaid or PlantUML, decided per diagram

Each diagram uses the notation that draws it best. As a starting point:

| Diagram | Notation | Why |
| ------- | -------- | --- |
| Sequence | Mermaid | reads well as text |
| Event model, process | Mermaid block diagram | a grid keeps each lane on its row |
| C4 context, containers, components | PlantUML with C4-PlantUML | real C4 shapes and layout |
| Deployment | PlantUML with AWS Icons for PlantUML | AWS resources as AWS draws them |

Every diagram is a source file next to its page, a `.mmd` for Mermaid or a
`.puml` for PlantUML, with its rendered `.svg` committed beside it and embedded
by relative path. GitHub draws Mermaid in a browser but the GitHub app shows it
as code, and GitHub does not render PlantUML at all, so the page shows the
render and every reader sees the same diagram.

A PlantUML diagram includes only from PlantUML's standard library (`<C4/…>`,
and `<awslib20/…>` for the current AWS icons), so it renders without a network.
A Mermaid diagram is rendered with the Mermaid CLI and the example's
`docs/mermaid.json`, which draws labels as SVG text, so the render shows as an
image.

An event model reads left to right as a timeline, on three rows:

- triggers (people, external systems, automations) at the top;
- commands and read models in the middle;
- events at the bottom, each a column after the command that appended it.

The slices follow each other in the order they happen. Lines run straight from
block to block, so the blocks are placed where no line crosses a third.

Commands are blue, events orange, read models green and automations grey.

## Rationale

- **The bounded context is the unit of reading.** Its page shows what it does,
  who it talks to, what runs and where. Its use case pages zoom in, the way C4
  zooms from context to code.
- **Drawn once, not per use case.** The context, containers and deployment are
  the same for every use case of a context, so they live on the context page
  and do not drift between copies.
- **The docs mirror the code.** A page is at its code's path under
  `docs/modules/`, so the page for a use case is found from its folder, and
  all of the example's docs are in one place. The pages and their diagrams
  stay out of the code tree. A `README.md` renders when its folder is opened
  on GitHub.
- **The module's README is the way in.** It says what the module is and where
  to look, so a reader who opens the module is not dropped into its
  architecture.
- **Self-contained.** A context can be understood without leaving it, and
  nothing on its pages breaks when something outside moves.
- **The process is part of why a use case exists.** A use case built for a
  larger process shows that process where it is built, by whoever knows why. A
  use case built on its own stays small.
- **The event model is the process view.** In an event-sourced context,
  commands, events, read models and automations on a timeline are the process,
  so there is no separate process diagram to keep in step.
- **The notation fits the diagram.** A Mermaid sequence reads well as text,
  and its block diagram keeps an event model's lanes on their rows. PlantUML
  has C4 shapes and AWS icons in its standard library.
- **A render looks the same everywhere.** A committed `.svg` shows as an image
  on github.com, in the GitHub app and in any Markdown viewer.

## Consequences

### Positive

- One place per bounded context to start reading, and one per use case to go
  deeper.
- The example's docs are in one folder, and each page is at its code's path.
- A context's docs can be read, moved or split out with it, as one folder
  under `docs/modules/`.

### Negative

- Facts from outside a context, such as how outcomes map to responses or how a
  shared adapter behaves, are restated in each context that needs them, and
  copies can drift apart.
- A process that several use cases were built for appears on each of their
  pages, so changing it means updating each of them.
- Every diagram needs a render: PlantUML with the PlantUML CLI, Mermaid with
  the Mermaid CLI and the example's config. A committed `.svg` goes stale when
  its source changes without a re-render. Nothing checks that yet.
- A page lives apart from its code. Moving or renaming a use case means
  moving its page too, and a review of the code does not show the page unless
  it is changed with it.
- An event model is wide. On a narrow screen its image has to be zoomed to be
  read.
- No use case has a page until the guideline is applied to it.

## Alternatives Considered

### Alternative 1: One architecture document for the whole system

**Rejected because:** it describes every context in one place, away from their
code, and has to link across contexts or repeat them.

### Alternative 2: Every section on every use case page

System context and containers included.

**Rejected because:** they are the same for all of a context's use cases, so
they would be drawn many times and drift.

### Alternative 3: A process overview next to the event model

**Rejected because:** in an event-sourced context the event model already is
the process, and a second process diagram says it twice.

### Alternative 4: Processes on the bounded context page

**Rejected because:** a process is part of why the use cases built for it
exist, so it belongs with them, written when they are built. The context page
stays an overview.

### Alternative 5: Link to decision records, shared code and other contexts

**Rejected because:** a reader has to leave the context to understand it, and
the links break when the other side moves or changes.

### Alternative 6: One notation for every diagram

**Rejected because:** Mermaid's C4 support is experimental and it has no AWS
icons, and PlantUML has no grid to keep an event model's lanes on their rows.

### Alternative 7: A Mermaid flowchart for event models

Each slice is a subgraph, and Mermaid lays the slices out as columns.

**Rejected because:** Mermaid places a flowchart's nodes itself, so the rows
line up across slices only roughly.

### Alternative 8: Mermaid written inline in the pages

GitHub draws a `mermaid` code block in the page, with no file to render or keep
in step.

**Rejected because:** the GitHub app shows the block as code, so a reader there
sees the source instead of the diagram.

### Alternative 9: Structurizr DSL as the C4 model

**Rejected because:** one model with many views is attractive, but it needs its
own tooling to render, and its views live apart from the pages.

### Alternative 10: A `docs/` folder in each module and each use case folder

**Rejected because:** the docs are spread through the code tree, so there is no
one place to read them, and each module mixes docs folders in with its code.

### Alternative 11: The pages as the module's and the use cases' `README.md`

**Rejected because:** the pages' diagram sources and renders mix with the code
files, and the module's README becomes its architecture page instead of the way
into the module.

## References

- ADR-0001: Modular Functional-Core / Imperative-Shell Folder Structure
- ADR-0014: A Rejection Is Colocated With Its Specification
- Simon Brown, *The C4 model for visualising software architecture*
- Adam Dymitruk, *Event Modeling*
- C4-PlantUML and AWS Icons for PlantUML, in the PlantUML standard library
- Mermaid
