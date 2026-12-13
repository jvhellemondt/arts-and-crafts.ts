import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import {
  parseJsonBody,
  causationIdFromHeaders,
  correlationIdFromHeaders,
} from "@arts-and-crafts/v5-aws";
import { parseSchema } from "@arts-and-crafts/v5-utils/adapters/inbound";
import type {
  LoadDomainEvents,
  PersistDecision,
} from "@arts-and-crafts/v5/adapters/outbound/capabilities";
import type {
  DynamicConsistencyResult,
  GatewayFailure,
} from "@arts-and-crafts/v5/adapters/outbound/shapes";
import type { Metadata } from "@arts-and-crafts/v5/core/shapes";
import type { MembershipEventV1 } from "@examples/modules/membership/core/events/index.ts";
import type { MembershipOpenedV1 } from "@examples/modules/membership/core/events/v1/MembershipOpenedV1.ts";
import type { MembershipAlreadyExists } from "../../rejections/MembershipAlreadyExists.ts";
import { ResultAsync, errAsync, okAsync } from "neverthrow";
import type {
  OutcomeOutbox,
  StagedOutcome,
} from "@examples/shared/adapters/outbound/OutcomeOutbox.ts";
import { OpenMembershipHandler } from "../../handler.ts";
import { OpenMembershipRepository } from "../../repository.ts";
import { toOpenMembershipCommand, type OpenMembershipCommand } from "../../command.ts";
import { openMembershipSchema } from "./schema.ts";

export function createOpenMembershipLambdaHandler(
  eventStore: LoadDomainEvents<
    MembershipEventV1,
    ResultAsync<DynamicConsistencyResult<MembershipEventV1>, GatewayFailure>
  >,
  writer: PersistDecision<
    OpenMembershipCommand,
    MembershipOpenedV1,
    never,
    MembershipAlreadyExists,
    ResultAsync<void, GatewayFailure>
  >,
  outbox: OutcomeOutbox,
) {
  const repository = new OpenMembershipRepository(eventStore);
  const handler = new OpenMembershipHandler(repository, writer);

  return (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
    return ResultAsync.combine([correlationIdFromHeaders()(event), causationIdFromHeaders()(event)])
      .map((parts): Metadata => Object.assign({}, ...parts))
      .andThen((metadata) => {
        const staged =
          (payload: unknown) =>
          <TOutcome extends StagedOutcome>(outcome: TOutcome) =>
            outbox
              .stage(outcome, { payload, metadata })
              .orElse(() => okAsync(undefined))
              .andThen(() => errAsync(outcome));

        return okAsync(event)
          .andThen(parseJsonBody)
          .orElse(staged(null))
          .andThen((body) =>
            parseSchema(openMembershipSchema)(body)
              .map((payload) => toOpenMembershipCommand({ payload, metadata }))
              .andThen((command) => handler.handle(command))
              .orElse(staged(body)),
          );
      })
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
