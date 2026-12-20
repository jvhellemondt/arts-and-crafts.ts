import type {
  FaultSimulationMode,
  SimulateFaults,
} from "@arts-and-crafts/v5/adapters/outbound/capabilities";
import type { GatewayFailure } from "@arts-and-crafts/v5/adapters/outbound/shapes";
import type { Outcome, WithMetadata } from "@arts-and-crafts/v5/core/shapes";
import { type ResultAsync, errAsync, okAsync } from "neverthrow";
import { v7 as uuidv7 } from "uuid";
import { OUTBOX_TABLE, InMemoryDatasource } from "./InMemoryDatasource.ts";
import type { Outbox } from "./Outbox.ts";
import { createStreamKey } from "@examples/shared/utils/createStreamKey.ts";

export type OutboxRow = {
  readonly id: string;
  readonly stagedAt: number;
  readonly outcome: WithMetadata<Outcome>;
};

export class InMemoryOutbox implements Outbox, SimulateFaults {
  private simulation?: FaultSimulationMode;

  constructor(private readonly datasource: InMemoryDatasource = new InMemoryDatasource()) {}

  simulate(mode: "offline"): void {
    this.simulation = mode;
  }

  restore(): void {
    this.simulation = undefined;
  }

  get isSimulating(): boolean {
    return this.simulation !== undefined;
  }

  get activeFault(): FaultSimulationMode | undefined {
    return this.simulation;
  }

  stage(outcome: WithMetadata<Outcome>): ResultAsync<void, GatewayFailure> {
    if (this.activeFault === "offline")
      return errAsync({
        kind: "failure",
        code: "GATEWAY_FAILURE",
        gateway: "InMemoryOutbox",
        reason: "The Outbox has been set to offline mode",
      });

    const row: OutboxRow = { id: rowIdFor(outcome), stagedAt: Date.now(), outcome };
    return this.datasource
      .read<OutboxRow>(OUTBOX_TABLE)
      .andThen((rows) =>
        rows.some((staged) => staged.id === row.id)
          ? okAsync(undefined)
          : this.datasource.write(OUTBOX_TABLE, [row]),
      );
  }
}

function rowIdFor(outcome: WithMetadata<Outcome>): string {
  return outcome.kind === "rejection"
    ? createStreamKey("Rejection", outcome.metadata.causationId)
    : uuidv7();
}
