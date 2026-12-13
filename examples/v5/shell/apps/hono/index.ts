import { Hono } from "hono";
import { compress } from "hono/compress";
import { cors } from "hono/cors";
import { csrf } from "hono/csrf";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import { logger } from "hono/logger";
import { timeout } from "hono/timeout";
import { timing } from "hono/timing";
import { trimTrailingSlash } from "hono/trailing-slash";
import type {
  LoadDomainEvents,
  AppendToEventStore,
  PersistDecision,
  LoadProjection,
} from "@arts-and-crafts/v5/adapters/outbound/capabilities";
import type {
  DynamicConsistencyResult,
  GatewayFailure,
} from "@arts-and-crafts/v5/adapters/outbound/shapes";
import type { AppendFailure } from "@examples/shared/adapters/outbound/EventStore.InMemory.ts";
import type { MembershipAlreadyExists } from "@examples/modules/membership/useCases/commands/openMembership/rejections/MembershipAlreadyExists.ts";
import type { MembershipEventV1 } from "@examples/modules/membership/core/events/index.ts";
import type { MembershipOpenedV1 } from "@examples/modules/membership/core/events/v1/MembershipOpenedV1.ts";
import type { OpenMembershipCommand } from "@examples/modules/membership/useCases/commands/openMembership/command.ts";
import type { ListMembershipsProjection } from "@examples/modules/membership/useCases/queries/listMemberships/projection.ts";
import type { ResultAsync } from "neverthrow";
import type { OutcomeOutbox } from "@examples/shared/adapters/outbound/OutcomeOutbox.ts";
import { createOpenMembershipHonoHandler } from "@examples/modules/membership/useCases/commands/openMembership/adapters/inbound/hono.ts";
import { createListMembershipsHonoHandler } from "@examples/modules/membership/useCases/queries/listMemberships/adapters/inbound/hono.ts";
import { createReportEmailBounceHonoHandler } from "@examples/modules/membership/useCases/policies/reportEmailBounce/adapters/inbound/hono.ts";

export function createHonoApp(
  eventStore: LoadDomainEvents<
    MembershipEventV1,
    ResultAsync<DynamicConsistencyResult<MembershipEventV1>, GatewayFailure>
  > &
    AppendToEventStore<MembershipEventV1, ResultAsync<void, AppendFailure>>,
  writer: PersistDecision<
    OpenMembershipCommand,
    MembershipOpenedV1,
    never,
    MembershipAlreadyExists,
    ResultAsync<void, GatewayFailure>
  >,
  outbox: OutcomeOutbox,
  listMembershipsProjectionLoader: LoadProjection<
    ListMembershipsProjection,
    ResultAsync<ListMembershipsProjection, GatewayFailure>
  >,
) {
  const app = new Hono();
  app.use(
    compress(),
    cors(),
    csrf(),
    logger(),
    requestId(),
    secureHeaders(),
    timeout(5000),
    timing(),
    trimTrailingSlash(),
  );

  app
    .post("membership/open", createOpenMembershipHonoHandler(eventStore, writer, outbox))
    .get("memberships", createListMembershipsHonoHandler(listMembershipsProjectionLoader))
    .post("webhooks/email", createReportEmailBounceHonoHandler(outbox));

  app.notFound((c) => {
    return c.text("Not found", 404);
  });

  app.onError((_err, c) => {
    return c.json({ code: "INTERNAL_ERROR", reason: "Internal server error" }, 500);
  });

  return app;
}
