import { InMemoryEventStore } from "@examples/shared/adapters/outbound/EventStore.InMemory.ts";
import {
  InMemoryOutbox,
  type OutboxRow,
} from "@examples/shared/adapters/outbound/Outbox.InMemory.ts";
import {
  InMemoryDatasource,
  OUTBOX_TABLE,
} from "@examples/shared/adapters/outbound/InMemoryDatasource.ts";
import { InMemoryDecisionWriter } from "@examples/shared/adapters/outbound/DecisionWriter.InMemory.ts";
import type { MembershipEventV1 } from "@examples/modules/membership/core/events/index.ts";
import type { MembershipAlreadyExists } from "./rejections/MembershipAlreadyExists.ts";
import {
  createOpenMembershipCommand,
  openMembershipCommandPayload,
  type OpenMembershipCommand,
} from "./command.ts";
import { OpenMembershipHandler } from "./handler.ts";
import { randomUUID } from "node:crypto";
import { OpenMembershipRepository } from "./repository.ts";
import { v7 as uuidv7 } from "uuid";

const command = createOpenMembershipCommand(
  openMembershipCommandPayload.parse({
    membershipId: uuidv7(),
    name: "Jane Doe",
    email: "jane@example.com",
  }),
  { correlationId: randomUUID(), causationId: randomUUID() },
);

describe("OpenMembershipHandler", () => {
  let datasource: InMemoryDatasource;
  let eventStore: InMemoryEventStore<MembershipEventV1>;
  let outbox: InMemoryOutbox;
  let writer: InMemoryDecisionWriter<
    OpenMembershipCommand,
    MembershipEventV1,
    MembershipAlreadyExists
  >;
  let repository: OpenMembershipRepository;
  let handler: OpenMembershipHandler;

  beforeEach(() => {
    datasource = new InMemoryDatasource();
    eventStore = new InMemoryEventStore<MembershipEventV1>(datasource);
    outbox = new InMemoryOutbox(datasource);
    writer = new InMemoryDecisionWriter(eventStore, outbox);
    repository = new OpenMembershipRepository(eventStore);
    handler = new OpenMembershipHandler(repository, writer);
  });

  it("returns an accepted decision when the membership is successfully opened", async () => {
    const decision = (await handler.handle(command)).match(
      (decision) => decision,
      (failure) => {
        throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
      },
    );
    expect(decision.accepted).toBe(true);
  });

  it("returns a rejected decision (in the Ok channel) when the membership already exists", async () => {
    await handler.handle(command);

    const decision = (await handler.handle(command)).match(
      (decision) => decision,
      (failure) => {
        throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
      },
    );

    expect(decision).toMatchObject({
      accepted: false,
      rejection: {
        code: "MEMBERSHIP_ALREADY_EXISTS",
        kind: "rejection",
        reason: "Membership already exists",
      },
    });
  });

  it("stages the rejection when the membership already exists", async () => {
    await handler.handle(command);
    await handler.handle(command);

    const rows = (await datasource.read<OutboxRow>(OUTBOX_TABLE)).match(
      (rows) => rows,
      (failure) => {
        throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
      },
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      payload: { name: "Jane Doe", email: "jane@example.com" },
      metadata: { causationId: command.id },
      outcome: {
        kind: "rejection",
        code: "MEMBERSHIP_ALREADY_EXISTS",
        reason: "Membership already exists",
      },
    });
  });

  it("returns a GatewayFailure when the event store is offline (fails at load, before any write)", async () => {
    eventStore.simulate("offline");
    const failure = (await handler.handle(command)).match(
      (decision) => {
        throw new Error(`Expected Err, got Ok: ${JSON.stringify(decision)}`);
      },
      (failure) => failure,
    );
    expect(failure).toMatchObject({ code: "GATEWAY_FAILURE", gateway: "InMemoryEventStore" });
  });

  it("opens the membership while the outbox is offline, since an accepted decision stages nothing", async () => {
    outbox.simulate("offline");
    const decision = (await handler.handle(command)).match(
      (decision) => decision,
      (failure) => {
        throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
      },
    );
    expect(decision.accepted).toBe(true);
  });

  it("returns a GatewayFailure when the outbox is offline and the command is rejected", async () => {
    await handler.handle(command);
    outbox.simulate("offline");

    const failure = (await handler.handle(command)).match(
      (decision) => {
        throw new Error(`Expected Err, got Ok: ${JSON.stringify(decision)}`);
      },
      (failure) => failure,
    );
    expect(failure).toMatchObject({ code: "GATEWAY_FAILURE", gateway: "InMemoryOutbox" });
  });
});
