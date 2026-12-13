import { Hono } from "hono";
import { createOpenMembershipHonoHandler } from "./hono.ts";
import type { MembershipEventV1 } from "@examples/modules/membership/core/events/index.ts";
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

const VALID_PAYLOAD = {
  name: "Alice",
  email: "alice@example.com",
};

const post = (app: Hono, body?: string) =>
  app.request("/", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-correlation-id": "correlation-1" },
    body,
  });

describe("createOpenMembershipHonoHandler", () => {
  let app: Hono;
  let datasource: InMemoryDatasource;
  let eventStore: InMemoryEventStore<MembershipEventV1>;
  let outbox: InMemoryOutbox;

  const staged = async () =>
    (await datasource.read<OutboxRow>(OUTBOX_TABLE)).match(
      (rows) => rows,
      (failure) => {
        throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
      },
    );

  beforeEach(() => {
    datasource = new InMemoryDatasource();
    eventStore = new InMemoryEventStore<MembershipEventV1>(datasource);
    outbox = new InMemoryOutbox(datasource);
    const writer = new InMemoryDecisionWriter(eventStore, outbox);
    app = new Hono();
    app.post("/", createOpenMembershipHonoHandler(eventStore, writer, outbox));
  });

  it("returns 202 with the new membership id on success, staging nothing", async () => {
    const res = await post(app, JSON.stringify(VALID_PAYLOAD));
    expect(res.status).toBe(202);
    const json = await res.json();
    expect(json).toMatchObject({ accepted: true });
    expect(typeof json.id).toBe("string");
    expect(await staged()).toEqual([]);
  });

  it("returns 409 when a membership with the same email already exists, staging the rejection", async () => {
    await post(app, JSON.stringify(VALID_PAYLOAD));
    const res = await post(app, JSON.stringify(VALID_PAYLOAD));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "MEMBERSHIP_ALREADY_EXISTS" });
    expect(await staged()).toEqual([
      expect.objectContaining({
        outcome: expect.objectContaining({ kind: "rejection" }),
      }),
    ]);
  });

  it("returns 400 when the payload fails schema validation, staging it with the body", async () => {
    const body = { name: "Alice", email: "not-an-email" };
    const res = await post(app, JSON.stringify(body));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "PARSE_FAILED" });
    expect(await staged()).toEqual([
      expect.objectContaining({
        payload: body,
        metadata: expect.objectContaining({ correlationId: "correlation-1" }),
        outcome: expect.objectContaining({ kind: "invalid", code: "PARSE_FAILED" }),
      }),
    ]);
  });

  it("returns 400 when the body is empty, staging it without a payload", async () => {
    const res = await post(app, JSON.stringify({}));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "NO_BODY" });
    expect(await staged()).toEqual([
      expect.objectContaining({
        payload: null,
        outcome: expect.objectContaining({ kind: "invalid", code: "NO_BODY" }),
      }),
    ]);
  });

  it("returns 503 when the event store is offline, staging the failure", async () => {
    eventStore.simulate("offline");
    const res = await post(app, JSON.stringify(VALID_PAYLOAD));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: "GATEWAY_FAILURE" });
    expect(await staged()).toEqual([
      expect.objectContaining({
        payload: VALID_PAYLOAD,
        outcome: expect.objectContaining({ kind: "failure", gateway: "InMemoryEventStore" }),
      }),
    ]);
  });

  it("still returns 400 when the outbox cannot stage the invalid outcome", async () => {
    outbox.simulate("offline");
    const res = await post(app, JSON.stringify({ name: "Alice" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "PARSE_FAILED" });
  });
});
