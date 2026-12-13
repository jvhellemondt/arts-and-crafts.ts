import type { MembershipEventV1 } from "@examples/modules/membership/core/events/index.ts";
import type { MembershipOpenedV1 } from "@examples/modules/membership/core/events/v1/MembershipOpenedV1.ts";
import { InMemoryCheckpointStore } from "@examples/shared/adapters/outbound/CheckpointStore.InMemory.ts";
import { InMemoryEmailGateway } from "@examples/shared/adapters/outbound/EmailGateway.ts";
import { InMemoryEventStore } from "@examples/shared/adapters/outbound/EventStore.InMemory.ts";
import {
  InMemoryDatasource,
  OUTBOX_TABLE,
} from "@examples/shared/adapters/outbound/InMemoryDatasource.ts";
import {
  InMemoryOutbox,
  type OutboxRow,
} from "@examples/shared/adapters/outbound/Outbox.InMemory.ts";
import { errAsync } from "neverthrow";
import { randomUUID } from "node:crypto";
import { createSendVerificationEmailSubscription } from "./eventStore.ts";

const makeOpened = (email = "jane@example.com"): MembershipOpenedV1 => ({
  kind: "domain",
  type: "MembershipOpened.v1",
  id: randomUUID(),
  concerns: [],
  payload: { membershipId: randomUUID(), name: "Jane Doe", email },
  commandId: randomUUID(),
  commandType: "OpenMembership",
  timestamp: Date.now(),
  metadata: { correlationId: randomUUID(), causationId: randomUUID() },
});

describe("createSendVerificationEmailSubscription", () => {
  let datasource: InMemoryDatasource;
  let eventStore: InMemoryEventStore<MembershipEventV1>;
  let checkpoints: InMemoryCheckpointStore;
  let gateway: InMemoryEmailGateway;
  let outbox: InMemoryOutbox;
  let tick: ReturnType<typeof createSendVerificationEmailSubscription>;

  const staged = async () =>
    (await datasource.read<OutboxRow>(OUTBOX_TABLE)).match(
      (rows) => rows,
      (failure) => {
        throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
      },
    );

  const checkpoint = async () =>
    (await checkpoints.loadCheckpoint()).match(
      (position) => position,
      (failure) => {
        throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
      },
    );

  const expectFailure = async () =>
    (await tick()).match(
      () => {
        throw new Error("Expected Err, got Ok");
      },
      (failure) => failure,
    );

  beforeEach(() => {
    datasource = new InMemoryDatasource();
    eventStore = new InMemoryEventStore<MembershipEventV1>(datasource);
    checkpoints = new InMemoryCheckpointStore();
    gateway = new InMemoryEmailGateway();
    outbox = new InMemoryOutbox(datasource);
    tick = createSendVerificationEmailSubscription(eventStore, checkpoints, gateway, outbox);
  });

  it("sends a verification email for every opened membership and advances past them", async () => {
    await eventStore.append([makeOpened("jane@example.com"), makeOpened("john@example.com")]);

    await tick();

    expect(gateway.sent.map((message) => message.to)).toEqual([
      "jane@example.com",
      "john@example.com",
    ]);
    expect(await checkpoint()).toBe(2);
    expect(await staged()).toEqual([]);
  });

  it("only handles events after its checkpoint", async () => {
    await eventStore.append([makeOpened("jane@example.com")]);
    await tick();
    await eventStore.append([makeOpened("john@example.com")]);

    await tick();

    expect(gateway.sent.map((message) => message.to)).toEqual([
      "jane@example.com",
      "john@example.com",
    ]);
  });

  it("reads at most one batch per tick", async () => {
    tick = createSendVerificationEmailSubscription(eventStore, checkpoints, gateway, outbox, 1);
    await eventStore.append([makeOpened("jane@example.com"), makeOpened("john@example.com")]);

    await tick();

    expect(gateway.sent).toHaveLength(1);
    expect(await checkpoint()).toBe(1);
  });

  it("advances past events it does not react to without sending anything", async () => {
    const other = { ...makeOpened(), type: "EmailVerified.v1" } as unknown as MembershipEventV1;
    await eventStore.append([other]);

    await tick();

    expect(gateway.sent).toEqual([]);
    expect(await checkpoint()).toBe(1);
  });

  it("stages a failed send with the event as its cause, keeps its checkpoint and retries next tick", async () => {
    const opened = makeOpened();
    await eventStore.append([opened]);
    gateway.simulate("offline");

    expect(await expectFailure()).toMatchObject({ gateway: "InMemoryEmailGateway" });
    expect(await checkpoint()).toBe(0);
    expect(await staged()).toEqual([
      expect.objectContaining({
        outcome: expect.objectContaining({ kind: "failure" }),
        payload: opened.payload,
        metadata: { ...opened.metadata, causationId: opened.id },
      }),
    ]);

    gateway.restore();
    await tick();

    expect(gateway.sent.map((message) => message.idempotencyKey)).toEqual([opened.id]);
    expect(await checkpoint()).toBe(1);
  });

  it("sends the email once when its checkpoint could not be advanced and the event is handled again", async () => {
    await eventStore.append([makeOpened()]);
    vi.spyOn(checkpoints, "advanceCheckpoint").mockReturnValueOnce(
      errAsync({
        kind: "failure",
        code: "GATEWAY_FAILURE",
        gateway: "InMemoryCheckpointStore",
        reason: "offline",
      }),
    );

    expect(await expectFailure()).toMatchObject({ gateway: "InMemoryCheckpointStore" });
    await tick();

    expect(gateway.sent).toHaveLength(1);
    expect(await checkpoint()).toBe(1);
  });

  it("stages a failure without a payload when its checkpoint cannot be loaded", async () => {
    checkpoints.simulate("offline");

    expect(await expectFailure()).toMatchObject({ gateway: "InMemoryCheckpointStore" });
    expect(await staged()).toEqual([
      expect.objectContaining({
        outcome: expect.objectContaining({ kind: "failure" }),
        payload: null,
      }),
    ]);
  });

  it("stages a failure when the event store cannot be read", async () => {
    eventStore.simulate("offline");

    expect(await expectFailure()).toMatchObject({ gateway: "InMemoryEventStore" });
    expect(await staged()).toHaveLength(1);
  });

  it("still returns the load failure when the outbox cannot stage it", async () => {
    checkpoints.simulate("offline");
    outbox.simulate("offline");

    expect(await expectFailure()).toMatchObject({ gateway: "InMemoryCheckpointStore" });
  });

  it("still returns the failure when the outbox cannot stage it", async () => {
    await eventStore.append([makeOpened()]);
    gateway.simulate("offline");
    outbox.simulate("offline");

    expect(await expectFailure()).toMatchObject({ gateway: "InMemoryEmailGateway" });
  });
});
