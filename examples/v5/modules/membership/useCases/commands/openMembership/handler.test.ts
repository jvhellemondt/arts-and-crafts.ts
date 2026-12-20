import { InMemoryEventStore } from "@examples/shared/adapters/outbound/EventStore.InMemory.ts";
import type { MembershipEventV1 } from "@examples/modules/membership/core/events/index.ts";
import { ANCHOR_EMAIL, ANCHOR_MEMBERSHIP } from "@examples/modules/membership/core/anchors.ts";
import { createStreamKey } from "@examples/shared/utils/createStreamKey.ts";
import {
  OPEN_MEMBERSHIP,
  createOpenMembershipCommand,
  openMembershipCommandPayload,
} from "./command.ts";
import type { MembershipOpenedV1 } from "@examples/modules/membership/core/events/v1/MembershipOpenedV1.ts";
import { commandConcern } from "@examples/shared/utils/commandConcern.ts";
import { OpenMembershipHandler } from "./handler.ts";
import { randomUUID } from "node:crypto";
import { OpenMembershipRepository } from "./repository.ts";
import { v7 as uuidv7 } from "uuid";
import { errAsync } from "neverthrow";
import type { GatewayFailure } from "@arts-and-crafts/v5/adapters/outbound/shapes";

const command = createOpenMembershipCommand(
  openMembershipCommandPayload.parse({
    membershipId: uuidv7(),
    name: "Jane Doe",
    email: "jane@example.com",
  }),
  { correlationId: randomUUID(), causationId: randomUUID() },
);

describe("OpenMembershipHandler", () => {
  let eventStore: InMemoryEventStore<MembershipEventV1>;
  let handler: OpenMembershipHandler;

  beforeEach(() => {
    eventStore = new InMemoryEventStore<MembershipEventV1>();
    handler = new OpenMembershipHandler(new OpenMembershipRepository(eventStore));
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

  it("returns the rejection with its metadata and appends nothing when the membership already exists", async () => {
    await handler.handle(command);
    const appendSpy = vi.spyOn(eventStore, "append");

    const decision = (await handler.handle(command)).match(
      (decision) => decision,
      (failure) => {
        throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
      },
    );

    expect(decision).toMatchObject({
      accepted: false,
      rejection: { metadata: { ...command.metadata, causationId: command.id } },
    });
    expect(appendSpy).not.toHaveBeenCalled();
  });

  it("appends the accepted events through the repository", async () => {
    await handler.handle(command);

    const { events } = (
      await eventStore.load([createStreamKey(ANCHOR_MEMBERSHIP, command.payload.membershipId)])
    ).match(
      (result) => result,
      (failure) => {
        throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
      },
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: "MembershipOpened.v1",
      payload: { membershipId: command.payload.membershipId },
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

  it("returns a GatewayFailure when the append fails after the decision is accepted", async () => {
    vi.spyOn(eventStore, "append").mockReturnValueOnce(
      errAsync({
        kind: "failure",
        code: "GATEWAY_FAILURE",
        gateway: "InMemoryEventStore",
        reason: "Simulated offline",
      }),
    );

    const failure = (await handler.handle(command)).match(
      (decision) => {
        throw new Error(`Expected Err, got Ok: ${JSON.stringify(decision)}`);
      },
      (failure) => failure,
    );
    expect(failure).toMatchObject({ code: "GATEWAY_FAILURE", gateway: "InMemoryEventStore" });
  });

  describe("when another append lands between its load and its append", () => {
    const emailConcern = createStreamKey(ANCHOR_EMAIL, command.payload.email);

    const competing = (commandId: string): MembershipOpenedV1 => {
      const membershipId = uuidv7();
      return {
        type: "MembershipOpened.v1",
        kind: "domain",
        id: uuidv7(),
        timestamp: Date.now(),
        commandId,
        commandType: OPEN_MEMBERSHIP,
        concerns: [
          createStreamKey(ANCHOR_MEMBERSHIP, membershipId),
          emailConcern,
          commandConcern(commandId),
        ],
        payload: { membershipId, name: "Jane Roe", email: command.payload.email },
        metadata: command.metadata,
      };
    };

    const landsAfterFirstLoad = (event: MembershipOpenedV1) => {
      const load = eventStore.load.bind(eventStore);
      return vi.spyOn(eventStore, "load").mockImplementationOnce((concerns) =>
        load(concerns).andThen((result) =>
          eventStore
            .append([event])
            .map(() => result)
            .mapErr((failure): GatewayFailure => ({ ...failure, code: "GATEWAY_FAILURE" })),
        ),
      );
    };

    it("decides again, and rejects when the other append claimed the email", async () => {
      const load = landsAfterFirstLoad(competing(uuidv7()));

      const decision = (await handler.handle(command)).match(
        (decision) => decision,
        (failure) => {
          throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
        },
      );

      expect(decision).toMatchObject({
        accepted: false,
        rejection: { code: "MEMBERSHIP_ALREADY_EXISTS" },
      });
      expect(load).toHaveBeenCalledTimes(2);
      const { events } = (await eventStore.load([emailConcern])).match(
        (result) => result,
        (failure) => {
          throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
        },
      );
      expect(events).toHaveLength(1);
    });

    it("does not decide again when the same command was appended, and fails", async () => {
      const load = landsAfterFirstLoad(competing(command.id));

      const failure = (await handler.handle(command)).match(
        (decision) => {
          throw new Error(`Expected Err, got Ok: ${JSON.stringify(decision)}`);
        },
        (failure) => failure,
      );

      expect(failure).toMatchObject({ code: "GATEWAY_FAILURE", gateway: "InMemoryEventStore" });
      expect(load).toHaveBeenCalledTimes(1);
    });

    it("fails when the second attempt conflicts too", async () => {
      const conflict = {
        kind: "failure" as const,
        code: "CONCURRENCY_CONFLICT" as const,
        gateway: "InMemoryEventStore",
        reason: `concern(s) moved on since they were read: ${emailConcern}`,
        concerns: [emailConcern],
      };
      const append = vi
        .spyOn(eventStore, "append")
        .mockReturnValueOnce(errAsync(conflict))
        .mockReturnValueOnce(errAsync(conflict));

      const failure = (await handler.handle(command)).match(
        (decision) => {
          throw new Error(`Expected Err, got Ok: ${JSON.stringify(decision)}`);
        },
        (failure) => failure,
      );

      expect(failure).toMatchObject({ code: "GATEWAY_FAILURE", concerns: [emailConcern] });
      expect(append).toHaveBeenCalledTimes(2);
    });
  });
});
