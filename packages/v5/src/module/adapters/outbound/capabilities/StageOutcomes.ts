import type { Failure } from "../../../core/shapes/Failure.ts";
import type { Invalid } from "../../../core/shapes/Invalid.ts";
import type { Rejection } from "../../../core/shapes/Rejection.ts";
import type { GatewayFailure } from "../shapes/GatewayFailure.ts";
import type { OutcomeContext } from "../shapes/OutcomeContext.ts";

export interface StageOutcomes<
  TOutcome extends Rejection | Failure | Invalid = Rejection | Failure | Invalid,
  TResult = Promise<void | GatewayFailure>,
> {
  stage(outcome: TOutcome, context: OutcomeContext): TResult;
}
