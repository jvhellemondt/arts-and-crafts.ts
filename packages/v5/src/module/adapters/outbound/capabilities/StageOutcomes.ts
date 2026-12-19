import type { Outcome } from "../../../core/shapes/Outcome.ts";
import type { WithMetadata } from "../../../core/shapes/WithMetadata.ts";
import type { GatewayFailure } from "../shapes/GatewayFailure.ts";

export interface StageOutcomes<
  TOutcome extends Outcome = Outcome,
  TResult = Promise<void | GatewayFailure>,
> {
  stage(outcome: WithMetadata<TOutcome>): TResult;
}
