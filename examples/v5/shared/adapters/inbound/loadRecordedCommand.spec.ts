import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { MembershipEventV1 } from "@examples/modules/membership/core/events/index.ts";
import { InMemoryEventStore } from "@examples/shared/adapters/outbound/EventStore.InMemory.ts";
import { commandConcern } from "@examples/shared/utils/commandConcern.ts";
import { loadRecordedCommand } from "./loadRecordedCommand.ts";

const makeEvent = (commandId: string): MembershipEventV1 => ({
  type: "MembershipOpened.v1",
  kind: "domain",
  concerns: [`Membership#${randomUUID()}`, commandConcern(commandId)],
  commandId,
  commandType: "OpenMembership",
  timestamp: Date.now(),
  id: randomUUID(),
  metadata: { correlationId: randomUUID(), causationId: randomUUID() },
  payload: { membershipId: randomUUID(), name: "Jane Doe", email: "jane@example.com" },
});

describe("loadRecordedCommand", () => {
  it("returns the events recorded for the command", async () => {
    const eventStore = new InMemoryEventStore<MembershipEventV1>();
    const recorded = makeEvent("command-1");
    await eventStore.append([recorded, makeEvent("command-2")]);

    expect(await loadRecordedCommand(eventStore)("command-1")).toEqual(
      expect.objectContaining({ value: [recorded] }),
    );
  });

  it("returns no events for a command that was never recorded", async () => {
    const eventStore = new InMemoryEventStore<MembershipEventV1>();

    expect(await loadRecordedCommand(eventStore)("command-1")).toEqual(
      expect.objectContaining({ value: [] }),
    );
  });

  it("returns the failure when the event store is offline", async () => {
    const eventStore = new InMemoryEventStore<MembershipEventV1>();
    eventStore.simulate("offline");

    expect((await loadRecordedCommand(eventStore)("command-1")).isErr()).toBe(true);
  });
});
