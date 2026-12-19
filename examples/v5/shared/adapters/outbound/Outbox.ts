import type { StageOutcomes } from "@arts-and-crafts/v5/adapters/outbound/capabilities";
import type { GatewayFailure } from "@arts-and-crafts/v5/adapters/outbound/shapes";
import type { Outcome } from "@arts-and-crafts/v5/core/shapes";
import type { ResultAsync } from "neverthrow";

export type Outbox = StageOutcomes<Outcome, ResultAsync<void, GatewayFailure>>;
