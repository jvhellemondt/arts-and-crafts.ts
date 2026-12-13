import type {
  FaultSimulationMode,
  SimulateFaults,
} from "@arts-and-crafts/v5/adapters/outbound/capabilities";
import type { GatewayFailure, OutcomeContext } from "@arts-and-crafts/v5/adapters/outbound/shapes";
import { type ResultAsync, errAsync } from "neverthrow";
import { v7 as uuidv7 } from "uuid";
import { OUTBOX_TABLE, InMemoryDatasource } from "./InMemoryDatasource.ts";
import type { OutcomeOutbox, StagedOutcome } from "./OutcomeOutbox.ts";

export type OutboxRow = OutcomeContext & {
  readonly id: string;
  readonly stagedAt: number;
  readonly outcome: StagedOutcome;
};

export class InMemoryOutbox implements OutcomeOutbox, SimulateFaults {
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

  stage(outcome: StagedOutcome, context: OutcomeContext): ResultAsync<void, GatewayFailure> {
    if (this.activeFault === "offline")
      return errAsync({
        kind: "failure",
        code: "GATEWAY_FAILURE",
        gateway: "InMemoryOutbox",
        reason: "The Outbox has been set to offline mode",
      });

    const row: OutboxRow = { id: uuidv7(), stagedAt: Date.now(), outcome, ...context };
    return this.datasource.write(OUTBOX_TABLE, [row]);
  }
}
