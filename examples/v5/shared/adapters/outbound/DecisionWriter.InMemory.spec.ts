import { InMemoryDecisionWriter } from "./DecisionWriter.InMemory.ts";
import { InMemoryEventStore } from "./EventStore.InMemory.ts";
import { InMemoryOutbox, type OutboxRow } from "./Outbox.InMemory.ts";
import { InMemoryDatasource, OUTBOX_TABLE } from "./InMemoryDatasource.ts";
import type { DomainEvent, Rejection } from "@arts-and-crafts/v5/core/shapes";
import type { StreamKey } from "@arts-and-crafts/v5/adapters/outbound/shapes";
import type { Command, Decision } from "@arts-and-crafts/v5/useCases/command/shapes";
import { errAsync } from "neverthrow";
import { randomUUID } from "node:crypto";

interface TestDomainEvent extends DomainEvent<"TestDomainEvent", { name: string }> {}
interface TestCommand extends Command<"TestCommand", { name: string }> {}
interface TestRejection extends Rejection<"TEST_REJECTED"> {
  reason: "Test rejected";
}

const streamKey: StreamKey = "seat#1";

const makeCommand = (): TestCommand => ({
  kind: "command",
  type: "TestCommand",
  payload: { name: "Elon Musk" },
  timestamp: Date.now(),
  metadata: { correlationId: randomUUID(), causationId: randomUUID() },
  id: randomUUID(),
});

const makeEvent = (): TestDomainEvent => ({
  type: "TestDomainEvent",
  payload: { name: "Elon Musk" },
  concerns: [streamKey],
  kind: "domain",
  commandId: randomUUID(),
  commandType: "TestCommand",
  timestamp: Date.now(),
  metadata: { correlationId: randomUUID(), causationId: randomUUID() },
  id: randomUUID(),
});

const rejection: TestRejection = {
  kind: "rejection",
  code: "TEST_REJECTED",
  reason: "Test rejected",
};

const accepted = (event: TestDomainEvent): Decision<TestDomainEvent, never, TestRejection> => ({
  accepted: true,
  events: [event],
  intents: [],
});

const rejected: Decision<TestDomainEvent, never, TestRejection> = { accepted: false, rejection };

describe("InMemoryDecisionWriter", () => {
  let datasource: InMemoryDatasource;
  let eventStore: InMemoryEventStore<TestDomainEvent>;
  let outbox: InMemoryOutbox;
  let writer: InMemoryDecisionWriter<TestCommand, TestDomainEvent, TestRejection>;

  const loadEvents = async () =>
    (await eventStore.load([streamKey])).match(
      ({ events }) => events,
      (failure) => {
        throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
      },
    );

  const loadOutbox = async () =>
    (await datasource.read<OutboxRow>(OUTBOX_TABLE)).match(
      (rows) => rows,
      (failure) => {
        throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
      },
    );

  const expectFailure = async (decision: Decision<TestDomainEvent, never, TestRejection>) =>
    (await writer.persist(decision, makeCommand())).match(
      () => {
        throw new Error("Expected Err, got Ok");
      },
      (failure) => failure,
    );

  beforeEach(() => {
    datasource = new InMemoryDatasource();
    eventStore = new InMemoryEventStore<TestDomainEvent>(datasource);
    outbox = new InMemoryOutbox(datasource);
    writer = new InMemoryDecisionWriter(eventStore, outbox);
  });

  it("appends the events of an accepted decision and stages nothing", async () => {
    const event = makeEvent();

    await writer.persist(accepted(event), makeCommand());

    expect(await loadEvents()).toEqual([event]);
    expect(await loadOutbox()).toEqual([]);
  });

  it("stages the rejection with the command as its context and appends nothing", async () => {
    const command = makeCommand();

    await writer.persist(rejected, command);

    expect(await loadEvents()).toEqual([]);
    expect(await loadOutbox()).toEqual([
      expect.objectContaining({
        payload: command.payload,
        metadata: { ...command.metadata, causationId: command.id },
        outcome: rejection,
      }),
    ]);
  });

  it("returns the event store's GatewayFailure when it cannot append", async () => {
    eventStore.simulate("offline");

    expect(await expectFailure(accepted(makeEvent()))).toMatchObject({
      code: "GATEWAY_FAILURE",
      gateway: "InMemoryEventStore",
    });
  });

  it("reports a concurrency conflict from the append as a GatewayFailure", async () => {
    vi.spyOn(eventStore, "append").mockReturnValueOnce(
      errAsync({
        kind: "failure",
        code: "CONCURRENCY_CONFLICT",
        gateway: "InMemoryEventStore",
        reason: "concern(s) moved on since they were read: seat#1",
      }),
    );

    expect(await expectFailure(accepted(makeEvent()))).toMatchObject({
      code: "GATEWAY_FAILURE",
      gateway: "InMemoryEventStore",
    });
  });

  it("returns the outbox's GatewayFailure when it cannot stage a rejection", async () => {
    outbox.simulate("offline");

    expect(await expectFailure(rejected)).toMatchObject({
      code: "GATEWAY_FAILURE",
      gateway: "InMemoryOutbox",
    });
  });

  it("reports simulating and the active fault from either underlying store", () => {
    expect(writer.isSimulating).toBe(false);

    eventStore.simulate("offline");
    expect(writer.isSimulating).toBe(true);
    expect(writer.activeFault).toBe("offline");
    eventStore.restore();

    outbox.simulate("offline");
    expect(writer.isSimulating).toBe(true);
    expect(writer.activeFault).toBe("offline");
    outbox.restore();
    expect(writer.isSimulating).toBe(false);
  });

  it("takes down and brings back both stores with simulate/restore", async () => {
    writer.simulate("offline");
    expect(eventStore.isSimulating).toBe(true);
    expect(outbox.isSimulating).toBe(true);

    writer.restore();
    expect(eventStore.isSimulating).toBe(false);
    expect(outbox.isSimulating).toBe(false);

    const event = makeEvent();
    await writer.persist(accepted(event), makeCommand());
    expect(await loadEvents()).toEqual([event]);
  });
});
