import { InMemoryEventStore } from "@examples/shared/adapters/outbound/EventStore.InMemory.ts";
import { randomUUID } from "node:crypto";
import { OpenMembershipRepository } from "./repository.ts";
import { ANCHOR_EMAIL, ANCHOR_MEMBERSHIP } from "@examples/modules/membership/core/anchors.ts";
import type { MembershipOpenedV1 } from "@examples/modules/membership/core/events/v1/MembershipOpenedV1.ts";
import { createStreamKey } from "@examples/shared/utils/createStreamKey.ts";
import { commandConcern } from "@examples/shared/utils/commandConcern.ts";
import { OPEN_MEMBERSHIP } from "./command.ts";
import type { MembershipEventV1 } from "@examples/modules/membership/core/events/index.ts";

const validEmail = "jane@example.com";

const makeEvent = (aggregateId: string): MembershipOpenedV1 => ({
  type: "MembershipOpened.v1",
  kind: "domain",
  concerns: [createStreamKey(ANCHOR_MEMBERSHIP, aggregateId)],
  commandId: randomUUID(),
  commandType: OPEN_MEMBERSHIP,
  timestamp: Date.now(),
  id: randomUUID(),
  metadata: { correlationId: randomUUID(), causationId: randomUUID() },
  payload: { membershipId: aggregateId, name: "Jane Doe", email: validEmail },
});

describe("OpenMembershipRepository", () => {
  let eventStore: InMemoryEventStore<MembershipEventV1>;
  let repository: OpenMembershipRepository;

  beforeEach(() => {
    eventStore = new InMemoryEventStore<MembershipEventV1>();
    repository = new OpenMembershipRepository(eventStore);
  });

  describe("load", () => {
    it("returns initial state when no events exist for the aggregate", async () => {
      const aggregateId = randomUUID();

      const { state } = (await repository.load(aggregateId, validEmail)).match(
        (loaded) => loaded,
        (failure) => {
          throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
        },
      );

      expect(state).toEqual({ status: "initial", id: aggregateId });
    });

    it("returns the version of each concern it read", async () => {
      const aggregateId = randomUUID();
      await eventStore.append([makeEvent(aggregateId)]);

      const { versions } = (await repository.load(aggregateId, validEmail)).match(
        (loaded) => loaded,
        (failure) => {
          throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
        },
      );

      expect(versions).toEqual({
        [createStreamKey(ANCHOR_MEMBERSHIP, aggregateId)]: 1,
        [createStreamKey(ANCHOR_EMAIL, validEmail)]: 0,
      });
    });

    it("returns the evolved state after events exist for the aggregate", async () => {
      const aggregateId = randomUUID();
      await eventStore.append([makeEvent(aggregateId)]);

      const { state } = (await repository.load(aggregateId, validEmail)).match(
        (loaded) => loaded,
        (failure) => {
          throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
        },
      );

      expect(state).toMatchObject({
        status: "open",
        id: aggregateId,
        name: "Jane Doe",
        email: "jane@example.com",
      });
    });

    it("returns initial state for a different aggregate", async () => {
      const aggregateId = randomUUID();
      await eventStore.append([makeEvent(aggregateId)]);

      const otherId = randomUUID();
      const { state } = (await repository.load(otherId, validEmail)).match(
        (loaded) => loaded,
        (failure) => {
          throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
        },
      );

      expect(state).toEqual({ status: "initial", id: otherId });
    });

    it("returns a GatewayFailure when the event store is offline", async () => {
      eventStore.simulate("offline");

      const state = (await repository.load(randomUUID(), validEmail)).match(
        (state) => {
          throw new Error(`Expected Err, got Ok: ${JSON.stringify(state)}`);
        },
        (failure) => failure,
      );

      expect(state).toMatchObject({ code: "GATEWAY_FAILURE" });
    });
  });

  describe("append", () => {
    const appended = async (events: MembershipEventV1[], versions = {}) =>
      (await repository.append(events, versions)).match(
        () => undefined,
        (failure) => {
          throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
        },
      );

    const refused = async (events: MembershipEventV1[], versions = {}) =>
      (await repository.append(events, versions)).match(
        () => {
          throw new Error("Expected Err, got Ok");
        },
        (failure) => failure,
      );

    it("appends the events so a later load sees them", async () => {
      const aggregateId = randomUUID();

      await appended([makeEvent(aggregateId)]);

      const { state } = (await repository.load(aggregateId, validEmail)).match(
        (loaded) => loaded,
        (failure) => {
          throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
        },
      );
      expect(state).toMatchObject({ status: "open", id: aggregateId });
    });

    it("refuses a second append for the same command", async () => {
      const event = makeEvent(randomUUID());
      const recorded = { ...event, concerns: [...event.concerns, commandConcern(event.commandId)] };
      await appended([recorded]);

      const failure = await refused([{ ...recorded, id: randomUUID() }]);

      expect(failure).toMatchObject({
        code: "CONCURRENCY_CONFLICT",
        concerns: [commandConcern(event.commandId)],
      });
    });

    it("refuses the append when a concern it loaded moved on", async () => {
      const aggregateId = randomUUID();
      const emailConcern = createStreamKey(ANCHOR_EMAIL, validEmail);
      const { versions } = (await repository.load(aggregateId, validEmail)).match(
        (loaded) => loaded,
        (failure) => {
          throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
        },
      );
      const competing = makeEvent(randomUUID());
      await appended([{ ...competing, concerns: [...competing.concerns, emailConcern] }]);

      const failure = await refused([makeEvent(aggregateId)], versions);

      expect(failure).toMatchObject({ code: "CONCURRENCY_CONFLICT", concerns: [emailConcern] });
    });

    it("returns a GatewayFailure when the event store is offline", async () => {
      eventStore.simulate("offline");

      const failure = await refused([makeEvent(randomUUID())]);

      expect(failure).toMatchObject({ code: "GATEWAY_FAILURE", gateway: "InMemoryEventStore" });
    });
  });
});
