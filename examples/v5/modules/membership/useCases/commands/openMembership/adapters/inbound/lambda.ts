import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import {
  parseJsonBody,
  causationIdFromHeaders,
  correlationIdFromHeaders,
} from "@arts-and-crafts/v5-aws";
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
import type { OutcomeOutbox } from "@examples/shared/adapters/outbound/OutcomeOutbox.ts";
import { OpenMembershipHandler } from "../../handler.ts";
import { OpenMembershipRepository } from "../../repository.ts";
import { toOpenMembershipCommand } from "../../command.ts";
import { openMembershipSchema } from "./schema.ts";

export function createOpenMembershipLambdaHandler(
  eventStore: LoadDomainEvents<
    MembershipEventV1,
    ResultAsync<DynamicConsistencyResult<MembershipEventV1>, GatewayFailure>
  > &
    AppendToEventStore<MembershipEventV1, ResultAsync<void, AppendFailure>>,
  outbox: OutcomeOutbox,
) {
  const repository = new OpenMembershipRepository(eventStore);
  const handler = new OpenMembershipHandler(repository);

  return (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
    return ResultAsync.combine([correlationIdFromHeaders()(event), causationIdFromHeaders()(event)])
      .map((parts): Metadata => Object.assign({}, ...parts))
      .andThen((metadata) =>
        okAsync(event)
          .andThen(parseJsonBody)
          .orElse((invalid) =>
            outbox
              .stage({ ...invalid, metadata })
              .orElse(() => okAsync(undefined))
              .andThen(() => errAsync(invalid)),
          )
          .andThen((body) =>
            parseSchema(openMembershipSchema)(body)
              .map((payload) => toOpenMembershipCommand({ payload, metadata }))
              .andThen((command) => handler.handle(command))
              .andThen((decision) =>
                decision.accepted
                  ? okAsync(decision)
                  : outbox
                      .stage(decision.rejection)
                      .orElse(() => okAsync(undefined))
                      .map(() => decision),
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
        (decision): APIGatewayProxyStructuredResultV2 =>
          decision.accepted
            ? {
                statusCode: 202,
                body: JSON.stringify({
                  accepted: true,
                  id: decision.events[0].payload.membershipId,
                }),
              }
            : {
                statusCode: 409,
                body: JSON.stringify({
                  code: decision.rejection.code,
                  reason: decision.rejection.reason,
                }),
              },
        (error): APIGatewayProxyStructuredResultV2 => {
          if (error.kind === "failure")
            return { statusCode: 503, body: JSON.stringify({ code: "GATEWAY_FAILURE" }) };
          return {
            statusCode: 400,
            body: JSON.stringify({ code: error.code, reason: error.reason }),
          };
        },
      );
  };
}
