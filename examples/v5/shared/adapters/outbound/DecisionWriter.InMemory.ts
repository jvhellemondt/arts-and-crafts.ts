import type {
  FaultSimulationMode,
  PersistDecision,
  SimulateFaults,
} from "@arts-and-crafts/v5/adapters/outbound/capabilities";
import type { GatewayFailure } from "@arts-and-crafts/v5/adapters/outbound/shapes";
import type { DomainEvent, Rejection } from "@arts-and-crafts/v5/core/shapes";
import type { Command, Decision } from "@arts-and-crafts/v5/useCases/command/shapes";
import type { ResultAsync } from "neverthrow";
import type { InMemoryEventStore } from "./EventStore.InMemory.ts";
import type { InMemoryOutbox } from "./Outbox.InMemory.ts";

export class InMemoryDecisionWriter<
  TCommand extends Command,
  TEvent extends DomainEvent,
  TRejection extends Rejection,
>
  implements
    PersistDecision<TCommand, TEvent, never, TRejection, ResultAsync<void, GatewayFailure>>,
    SimulateFaults
{
  constructor(
    private readonly eventStore: InMemoryEventStore<TEvent>,
    private readonly outbox: InMemoryOutbox,
  ) {}

  simulate(mode: "offline"): void {
    this.eventStore.simulate(mode);
    this.outbox.simulate(mode);
  }

  restore(): void {
    this.eventStore.restore();
    this.outbox.restore();
  }

  get isSimulating(): boolean {
    return this.eventStore.isSimulating || this.outbox.isSimulating;
  }

  get activeFault(): FaultSimulationMode | undefined {
    return this.eventStore.activeFault ?? this.outbox.activeFault;
  }

  persist(
    decision: Decision<TEvent, never, TRejection>,
    command: TCommand,
  ): ResultAsync<void, GatewayFailure> {
    if (!decision.accepted)
      return this.outbox.stage(decision.rejection, {
        payload: command.payload,
        metadata: { ...command.metadata, causationId: command.id },
      });

    return this.eventStore
      .append(decision.events)
      .mapErr((failure): GatewayFailure => ({ ...failure, code: "GATEWAY_FAILURE" }));
  }
}
