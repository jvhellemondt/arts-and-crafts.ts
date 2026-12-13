import type { DomainEvent } from "../../../core/shapes/DomainEvent.ts";
import type { Rejection } from "../../../core/shapes/Rejection.ts";
import type { Decision } from "../shapes/Decision.ts";

export interface Decide<
  TCommand,
  TState,
  TEvent extends DomainEvent,
  TRejection extends Rejection = Rejection,
> {
  decide(command: TCommand, currentState: TState): Decision<TEvent, TRejection>;
}
