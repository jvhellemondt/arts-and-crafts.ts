import type { DomainEvent } from "../../../core/shapes/DomainEvent.ts";
import type { Rejection } from "../../../core/shapes/Rejection.ts";
import type { Decision } from "../../../useCases/command/shapes/Decision.ts";
import type { GatewayFailure } from "../shapes/GatewayFailure.ts";

export interface PersistDecision<
  TDomainEvent extends DomainEvent,
  TRejection extends Rejection,
  TReturn = Promise<void | GatewayFailure>,
> {
  persist(decision: Decision<TDomainEvent, TRejection>): TReturn;
}
