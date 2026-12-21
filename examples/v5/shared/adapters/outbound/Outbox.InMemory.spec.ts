import type { Invalid, Rejection, WithMetadata } from "@arts-and-crafts/v5/core/shapes";
import { InMemoryOutbox, type OutboxRow } from "./Outbox.InMemory.ts";
import { InMemoryDatasource, OUTBOX_TABLE } from "./InMemoryDatasource.ts";
import { randomUUID } from "node:crypto";

const makeInvalid = (code: string): WithMetadata<Invalid> => ({
  kind: "invalid",
  code,
  reason: "The candidate did not match the schema",
  metadata: { correlationId: randomUUID(), causationId: randomUUID() },
});

const makeRejection = (causationId: string): WithMetadata<Rejection> => ({
  kind: "rejection",
  code: "MEMBERSHIP_ALREADY_EXISTS",
  reason: "Membership already exists",
  metadata: { correlationId: randomUUID(), causationId },
});

describe("InMemoryOutbox", () => {
  let datasource: InMemoryDatasource;
  let outbox: InMemoryOutbox;

  const readTable = async () =>
    (await datasource.read<OutboxRow>(OUTBOX_TABLE)).match(
      (rows) => rows,
      (failure) => {
        throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
      },
    );

  beforeEach(() => {
    datasource = new InMemoryDatasource();
    outbox = new InMemoryOutbox(datasource);
  });

  it("stages an outcome as a row", async () => {
    const outcome = makeInvalid("PARSE_FAILED");

    await outbox.stage(outcome);

    expect(await readTable()).toEqual([
      {
        id: expect.any(String),
        stagedAt: expect.any(Number),
        outcome,
      },
    ]);
  });

  it("gives every staged row its own id", async () => {
    await outbox.stage(makeInvalid("PARSE_FAILED"));
    await outbox.stage(makeInvalid("PARSE_FAILED"));

    const [first, second] = await readTable();
    expect(first?.id).not.toBe(second?.id);
  });

  it("stages a rejection once per cause", async () => {
    await outbox.stage(makeRejection("command-1"));
    await outbox.stage(makeRejection("command-1"));
    await outbox.stage(makeRejection("command-2"));

    expect((await readTable()).map((row) => row.id)).toEqual([
      "Rejection#command-1",
      "Rejection#command-2",
    ]);
  });

  it("stages an invalid outcome on every attempt, whatever its cause", async () => {
    const outcome = makeInvalid("PARSE_FAILED");

    await outbox.stage(outcome);
    await outbox.stage(outcome);

    expect(await readTable()).toHaveLength(2);
  });

  it("appends to what the datasource already holds", async () => {
    await outbox.stage(makeInvalid("PARSE_FAILED"));
    await outbox.stage(makeInvalid("NO_BODY"));

    expect((await readTable()).map((row) => row.outcome.code)).toEqual(["PARSE_FAILED", "NO_BODY"]);
  });

  it("works without a datasource of its own being passed in", async () => {
    const standalone = new InMemoryOutbox();

    const result = await standalone.stage(makeInvalid("PARSE_FAILED"));

    expect(result.isOk()).toBe(true);
  });

  describe("when offline", () => {
    beforeEach(() => {
      outbox.simulate("offline");
    });

    it("reports the fault it is simulating", () => {
      expect(outbox.isSimulating).toBe(true);
      expect(outbox.activeFault).toBe("offline");
    });

    it("returns a GatewayFailure and stages nothing", async () => {
      const failure = (await outbox.stage(makeInvalid("PARSE_FAILED"))).match(
        () => {
          throw new Error("Expected Err, got Ok");
        },
        (failure) => failure,
      );

      expect(failure).toMatchObject({ code: "GATEWAY_FAILURE", gateway: "InMemoryOutbox" });
      expect(await readTable()).toEqual([]);
    });

    it("stages again once restored", async () => {
      outbox.restore();

      await outbox.stage(makeInvalid("PARSE_FAILED"));

      expect(outbox.isSimulating).toBe(false);
      expect(outbox.activeFault).toBeUndefined();
      expect(await readTable()).toHaveLength(1);
    });
  });
});
