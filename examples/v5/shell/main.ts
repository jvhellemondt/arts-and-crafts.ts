import { serve } from "@hono/node-server";
import { InMemoryEventStore } from "@examples/shared/adapters/outbound/EventStore.InMemory.ts";
import { InMemoryOutbox } from "@examples/shared/adapters/outbound/Outbox.InMemory.ts";
import { InMemoryDatasource } from "@examples/shared/adapters/outbound/InMemoryDatasource.ts";
import { InMemoryDecisionWriter } from "@examples/shared/adapters/outbound/DecisionWriter.InMemory.ts";
import { InMemoryCheckpointStore } from "@examples/shared/adapters/outbound/CheckpointStore.InMemory.ts";
import { InMemoryProjectionStore } from "@examples/shared/adapters/outbound/ProjectionStore.InMemory.ts";
import { InMemoryEmailGateway } from "@examples/shared/adapters/outbound/EmailGateway.ts";
import { createSendVerificationEmailSubscription } from "@examples/modules/membership/useCases/policies/sendVerificationEmail/adapters/inbound/eventStore.ts";
import {
  emptyProjection,
  type ListMembershipsProjection,
} from "@examples/modules/membership/useCases/queries/listMemberships/projection.ts";
import { ListMembershipsProjector } from "@examples/modules/membership/useCases/queries/listMemberships/projector.ts";
import { createHonoApp } from "./apps/hono/index.ts";
import type { MembershipEventV1 } from "@examples/modules/membership/core/events/index.ts";

const datasource = new InMemoryDatasource();

const eventStore = new InMemoryEventStore<MembershipEventV1>(datasource);
const outbox = new InMemoryOutbox(datasource);
const writer = new InMemoryDecisionWriter(eventStore, outbox);

const sendVerificationEmail = createSendVerificationEmailSubscription(
  eventStore,
  new InMemoryCheckpointStore(),
  new InMemoryEmailGateway(),
  outbox,
);

const listMembershipsStore = new InMemoryProjectionStore<ListMembershipsProjection>(
  emptyProjection,
);
const listMembershipsProjector = new ListMembershipsProjector(listMembershipsStore, eventStore);

const honoApp = createHonoApp(eventStore, writer, outbox, listMembershipsStore);

const POLICY_INTERVAL_MS = 1000;
const policyTimer = setInterval(() => {
  sendVerificationEmail().mapErr((failure) =>
    console.error("SendVerificationEmail failed:", failure),
  );
}, POLICY_INTERVAL_MS);

const PROJECTOR_INTERVAL_MS = 100;
const projectorTimer = setInterval(() => {
  listMembershipsProjector
    .tick()
    .catch((err) => console.error("ListMembershipsProjector error:", err));
}, PROJECTOR_INTERVAL_MS);

const PORT = 3000;
const server = serve({ fetch: honoApp.fetch, port: PORT }, (info) => {
  console.log(`Started development server: http://localhost:${info.port}`);
});

const shutdown = () => {
  clearInterval(policyTimer);
  clearInterval(projectorTimer);
  server.close(() => process.exit(0));
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
