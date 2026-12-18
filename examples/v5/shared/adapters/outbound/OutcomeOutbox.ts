import type { StageOutcomes } from "@arts-and-crafts/v5/adapters/outbound/capabilities";
import type { GatewayFailure } from "@arts-and-crafts/v5/adapters/outbound/shapes";
import type { Failure, Invalid, Rejection } from "@arts-and-crafts/v5/core/shapes";
import type { ResultAsync } from "neverthrow";

export type OutcomeOutbox = StageOutcomes<
  Rejection | Failure | Invalid,
  ResultAsync<void, GatewayFailure>
>;
