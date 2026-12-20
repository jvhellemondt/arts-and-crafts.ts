import type { Context } from "hono";
import {
  parseJsonBody,
  causationIdFromHeaders,
  commandIdFromHeaders,
  correlationIdFromHeaders,
} from "@arts-and-crafts/v5-hono";
import { parseSchema } from "@arts-and-crafts/v5-utils/adapters/inbound";
import type {
  AppendToEventStore,
  LoadDomainEvents,
} from "@arts-and-crafts/v5/adapters/outbound/capabilities";
import type {
  DynamicConsistencyResult,
  GatewayFailure,
} from "@arts-and-crafts/v5/adapters/outbound/shapes";
import type { Metadata } from "@arts-and-crafts/v5/core/shapes";
import type { MembershipEventV1 } from "@examples/modules/membership/core/events/index.ts";
import type { AppendFailure } from "@examples/shared/adapters/outbound/EventStore.InMemory.ts";
import { ResultAsync, errAsync, okAsync } from "neverthrow";
import type { Outbox } from "@examples/shared/adapters/outbound/Outbox.ts";
import { OpenMembershipHandler } from "../../handler.ts";
import { OpenMembershipRepository } from "../../repository.ts";
import { toOpenMembershipCommand } from "../../command.ts";
import { openMembershipSchema } from "./schema.ts";
import { loadRecordedCommand } from "@examples/shared/adapters/inbound/loadRecordedCommand.ts";
import type { OpenMembershipDecision } from "../../decision.ts";

export function createOpenMembershipHonoHandler(
  eventStore: LoadDomainEvents<
    MembershipEventV1,
    ResultAsync<DynamicConsistencyResult<MembershipEventV1>, GatewayFailure>
  > &
    AppendToEventStore<MembershipEventV1, ResultAsync<void, AppendFailure>>,
  outbox: Outbox,
) {
  const repository = new OpenMembershipRepository(eventStore);
  const handler = new OpenMembershipHandler(repository);
  const recorded = loadRecordedCommand(eventStore);

  return (c: Context) => {
    return ResultAsync.combine([correlationIdFromHeaders()(c), causationIdFromHeaders()(c)])
      .map((parts): Metadata => Object.assign({}, ...parts))
      .andThen((metadata) =>
        commandIdFromHeaders()(c)
          .andThen(({ commandId }) => parseJsonBody(c).map((body) => ({ commandId, body })))
          .orElse((invalid) =>
            outbox
              .stage({ ...invalid, metadata })
              .orElse(() => okAsync(undefined))
              .andThen(() => errAsync(invalid)),
          )
          .andThen(({ commandId, body }) =>
            recorded(commandId)
              .andThen(([recordedEvent, ...recordedEvents]) =>
                recordedEvent
                  ? okAsync<OpenMembershipDecision>({
                      accepted: true,
                      events: [recordedEvent, ...recordedEvents],
                    })
                  : parseSchema(openMembershipSchema)(body)
                      .map((payload) =>
                        toOpenMembershipCommand({ id: commandId, payload, metadata }),
                      )
                      .andThen((command) => handler.handle(command))
                      .andThen((decision) =>
                        decision.accepted
                          ? okAsync(decision)
                          : outbox
                              .stage(decision.rejection)
                              .orElse(() => okAsync(undefined))
                              .map(() => decision),
                      ),
              )
              .orElse((outcome) =>
                outbox
                  .stage({ ...outcome, metadata })
                  .orElse(() => okAsync(undefined))
                  .andThen(() => errAsync(outcome)),
              ),
          ),
      )
      .match(
        (decision) =>
          decision.accepted
            ? c.json({ accepted: true, id: decision.events[0].payload.membershipId }, 202)
            : c.json({ code: decision.rejection.code, reason: decision.rejection.reason }, 409),
        (error) => {
          if (error.kind === "failure") return c.json({ code: "GATEWAY_FAILURE" }, 503);
          return c.json({ code: error.code, reason: error.reason }, 400);
        },
      );
  };
}
