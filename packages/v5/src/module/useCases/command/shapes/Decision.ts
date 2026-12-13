import type { DomainEvent } from "../../../core/shapes/DomainEvent.ts";
import type { Rejection } from "../../../core/shapes/Rejection.ts";

export type Accepted<TEvent extends DomainEvent> = {
  readonly accepted: true;
  readonly events: [TEvent, ...TEvent[]];
};

export type Rejected<TRejection extends Rejection> = {
  readonly accepted: false;
  readonly rejection: TRejection;
};

export type Decision<TEvent extends DomainEvent, TRejection extends Rejection = Rejection> =
  | Accepted<TEvent>
  | Rejected<TRejection>;
