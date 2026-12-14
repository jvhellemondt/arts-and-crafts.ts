import type { Failure } from "../../../core/shapes/Failure.ts";
import type { Invalid } from "../../../core/shapes/Invalid.ts";
import type { Metadata } from "../../../core/shapes/Metadata.ts";
import type { Rejection } from "../../../core/shapes/Rejection.ts";
import type { GatewayFailure } from "../shapes/GatewayFailure.ts";

export interface StageOutcomes<
  TOutcome extends Rejection | Failure | Invalid = Rejection | Failure | Invalid,
  TResult = Promise<void | GatewayFailure>,
> {
  stage(
    outcome: TOutcome,
    context: { readonly payload: unknown; readonly metadata: Metadata },
  ): TResult;
}
