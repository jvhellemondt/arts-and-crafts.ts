import { InMemoryEventStore } from "@examples/shared/adapters/outbound/EventStore.InMemory.ts";
import { InMemoryOutbox } from "@examples/shared/adapters/outbound/Outbox.InMemory.ts";
import { InMemoryDatasource } from "@examples/shared/adapters/outbound/InMemoryDatasource.ts";
import type { MembershipEventV1 } from "@examples/modules/membership/core/events/index.ts";
import { createOpenMembershipLambdaHandler } from "@examples/modules/membership/useCases/commands/openMembership/adapters/inbound/lambda.ts";

const datasource = new InMemoryDatasource();

const eventStore = new InMemoryEventStore<MembershipEventV1>(datasource);
const outbox = new InMemoryOutbox(datasource);

export const handler = createOpenMembershipLambdaHandler(eventStore, outbox);
