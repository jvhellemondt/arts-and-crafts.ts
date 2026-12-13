import type {
  FaultSimulationMode,
  SimulateFaults,
} from "@arts-and-crafts/v5/adapters/outbound/capabilities";
import type { GatewayFailure } from "@arts-and-crafts/v5/adapters/outbound/shapes";
import { type ResultAsync, errAsync, okAsync } from "neverthrow";

export type EmailTags = {
  readonly useCase: string;
  readonly correlationId: string;
};

export type EmailMessage = {
  readonly to: string;
  readonly subject: string;
  readonly body: string;
  readonly idempotencyKey: string;
  readonly tags: EmailTags;
};

export interface EmailGateway {
  send(message: EmailMessage): ResultAsync<void, GatewayFailure>;
}

export class InMemoryEmailGateway implements EmailGateway, SimulateFaults {
  private simulation?: FaultSimulationMode;

  constructor(public readonly sent: EmailMessage[] = []) {}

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

  send(message: EmailMessage): ResultAsync<void, GatewayFailure> {
    if (this.activeFault === "offline")
      return errAsync({
        kind: "failure",
        code: "GATEWAY_FAILURE",
        gateway: "InMemoryEmailGateway",
        reason: "The EmailGateway has been set to offline mode",
      });

    if (!this.sent.some((sent) => sent.idempotencyKey === message.idempotencyKey))
      this.sent.push(message);
    return okAsync(undefined);
  }
}
