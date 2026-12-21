import { randomUUID } from "node:crypto";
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

const VALID_PAYLOAD = {
  name: "Alice",
  email: "alice@example.com",
};

const post = (app: Hono, body?: string, commandId: string | null = randomUUID()) =>
  app.request("/", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-correlation-id": "correlation-1",
      ...(commandId === null ? {} : { "x-command-id": commandId }),
    },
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
    app = new Hono();
    app.post("/", createOpenMembershipHonoHandler(eventStore, outbox));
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
        outcome: expect.objectContaining({
          kind: "rejection",
          code: "MEMBERSHIP_ALREADY_EXISTS",
          metadata: expect.objectContaining({ correlationId: "correlation-1" }),
        }),
      }),
    ]);
  });

  it("returns 409 when the email differs only in case and whitespace", async () => {
    await post(app, JSON.stringify(VALID_PAYLOAD));
    const res = await post(app, JSON.stringify({ ...VALID_PAYLOAD, email: " Alice@Example.COM " }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "MEMBERSHIP_ALREADY_EXISTS" });
  });

  it("still returns 409 when the outbox cannot stage the rejection", async () => {
    await post(app, JSON.stringify(VALID_PAYLOAD));
    outbox.simulate("offline");
    const res = await post(app, JSON.stringify(VALID_PAYLOAD));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "MEMBERSHIP_ALREADY_EXISTS" });
  });

  it("returns 400 when the payload fails schema validation, staging it", async () => {
    const body = { name: "Alice", email: "not-an-email" };
    const res = await post(app, JSON.stringify(body));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "PARSE_FAILED" });
    expect(await staged()).toEqual([
      expect.objectContaining({
        outcome: expect.objectContaining({
          kind: "invalid",
          code: "PARSE_FAILED",
          metadata: expect.objectContaining({ correlationId: "correlation-1" }),
        }),
      }),
    ]);
  });

  it("returns 400 when the body is empty, staging it", async () => {
    const res = await post(app, JSON.stringify({}));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "NO_BODY" });
    expect(await staged()).toEqual([
      expect.objectContaining({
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

  it("still returns 400 when the outbox cannot stage a missing body", async () => {
    outbox.simulate("offline");
    const res = await post(app, JSON.stringify({}));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "NO_BODY" });
  });

  it("returns 400 when the command id is missing, staging it", async () => {
    const res = await post(app, JSON.stringify(VALID_PAYLOAD), null);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "NO_COMMAND_ID" });
    expect(await staged()).toEqual([
      expect.objectContaining({
        outcome: expect.objectContaining({ kind: "invalid", code: "NO_COMMAND_ID" }),
      }),
    ]);
  });

  it("answers a retried command with the recorded membership id, appending nothing", async () => {
    const commandId = randomUUID();
    const first = await (await post(app, JSON.stringify(VALID_PAYLOAD), commandId)).json();
    const appendSpy = vi.spyOn(eventStore, "append");
    const res = await post(app, JSON.stringify(VALID_PAYLOAD), commandId);
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual(first);
    expect(appendSpy).not.toHaveBeenCalled();
    expect(await staged()).toEqual([]);
  });

  it("accepts a retried command whose first attempt failed", async () => {
    const commandId = randomUUID();
    eventStore.simulate("offline");
    await post(app, JSON.stringify(VALID_PAYLOAD), commandId);
    eventStore.restore();
    const res = await post(app, JSON.stringify(VALID_PAYLOAD), commandId);
    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({ accepted: true });
  });

  it("stages the rejection once when a rejected command is retried", async () => {
    await post(app, JSON.stringify(VALID_PAYLOAD));
    const commandId = randomUUID();
    await post(app, JSON.stringify(VALID_PAYLOAD), commandId);
    const res = await post(app, JSON.stringify(VALID_PAYLOAD), commandId);
    expect(res.status).toBe(409);
    expect(await staged()).toEqual([
      expect.objectContaining({
        id: `Rejection#${commandId}`,
        outcome: expect.objectContaining({ kind: "rejection", code: "MEMBERSHIP_ALREADY_EXISTS" }),
      }),
    ]);
  });
});
