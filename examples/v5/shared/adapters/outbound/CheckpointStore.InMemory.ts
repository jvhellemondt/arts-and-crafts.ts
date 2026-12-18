import type {
  AdvanceCheckpoint,
  FaultSimulationMode,
  LoadCheckpoint,
  SimulateFaults,
} from "@arts-and-crafts/v5/adapters/outbound/capabilities";
import type { GatewayFailure } from "@arts-and-crafts/v5/adapters/outbound/shapes";
import { type ResultAsync, errAsync, okAsync } from "neverthrow";

export class InMemoryCheckpointStore
  implements
    LoadCheckpoint<ResultAsync<number, GatewayFailure>>,
    AdvanceCheckpoint<ResultAsync<void, GatewayFailure>>,
    SimulateFaults
{
  private checkpoint = 0;
  private simulation?: FaultSimulationMode;

  get isSimulating(): boolean {
    return this.simulation !== undefined;
  }

  get activeFault(): FaultSimulationMode | undefined {
    return this.simulation;
  }

  simulate(mode: FaultSimulationMode): void {
    this.simulation = mode;
  }

  restore(): void {
    this.simulation = undefined;
  }

  private offlineFailure(): GatewayFailure {
    return {
      kind: "failure",
      code: "GATEWAY_FAILURE",
      gateway: "InMemoryCheckpointStore",
      reason: "The CheckpointStore has been set to offline mode",
    };
  }

  loadCheckpoint(): ResultAsync<number, GatewayFailure> {
    if (this.activeFault === "offline") return errAsync(this.offlineFailure());
    return okAsync(this.checkpoint);
  }

  advanceCheckpoint(position: number): ResultAsync<void, GatewayFailure> {
    if (this.activeFault === "offline") return errAsync(this.offlineFailure());
    this.checkpoint = position;
    return okAsync(undefined);
  }
}
