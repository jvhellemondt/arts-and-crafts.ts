import type { LoadDomainEvents } from "@arts-and-crafts/v5/adapters/outbound/capabilities";
import type {
  DynamicConsistencyResult,
  GatewayFailure,
} from "@arts-and-crafts/v5/adapters/outbound/shapes";
import type { DomainEvent } from "@arts-and-crafts/v5/core/shapes";
import type { ResultAsync } from "neverthrow";
import { commandConcern } from "@examples/shared/utils/commandConcern.ts";

export function loadRecordedCommand<TEvent extends DomainEvent>(
  eventStore: LoadDomainEvents<
    TEvent,
    ResultAsync<DynamicConsistencyResult<TEvent>, GatewayFailure>
  >,
) {
  return (commandId: string): ResultAsync<TEvent[], GatewayFailure> =>
    eventStore.load([commandConcern(commandId)]).map(({ events }) => events);
}
