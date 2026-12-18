import { Hono } from "hono";
import {
  InMemoryDatasource,
  OUTBOX_TABLE,
} from "@examples/shared/adapters/outbound/InMemoryDatasource.ts";
import {
  InMemoryOutbox,
  type OutboxRow,
} from "@examples/shared/adapters/outbound/Outbox.InMemory.ts";
import { createReportEmailBounceHonoHandler } from "./hono.ts";

const report = {
  id: "report-1",
  idempotencyKey: "event-1",
  recipient: "jane@example.com",
  tags: { correlationId: "correlation-1" },
};

const post = (app: Hono, body: string) =>
  app.request("/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });

describe("createReportEmailBounceHonoHandler", () => {
  let app: Hono;
  let datasource: InMemoryDatasource;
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
    outbox = new InMemoryOutbox(datasource);
    app = new Hono();
    app.post("/", createReportEmailBounceHonoHandler(outbox));
  });

  it("returns 204 and stages a bounce as a failure", async () => {
    const res = await post(
      app,
      JSON.stringify({ ...report, type: "bounced", reason: "No mailbox" }),
    );

    expect(res.status).toBe(204);
    expect(await staged()).toEqual([
      expect.objectContaining({
        outcome: expect.objectContaining({ kind: "failure", code: "EMAIL_BOUNCED" }),
      }),
    ]);
  });

  it("returns 204 and stages nothing for a delivery", async () => {
    const res = await post(app, JSON.stringify({ ...report, type: "delivered" }));

    expect(res.status).toBe(204);
    expect(await staged()).toEqual([]);
  });

  it("returns 400 and stages a report that does not match the schema", async () => {
    const body = { ...report, type: "bounced" };

    const res = await post(app, JSON.stringify(body));

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "PARSE_FAILED" });
    expect(await staged()).toEqual([
      expect.objectContaining({
        outcome: expect.objectContaining({ kind: "invalid" }),
      }),
    ]);
  });

  it("returns 400 and stages a malformed body", async () => {
    const res = await post(app, "not json");

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "MALFORMED_JSON" });
    expect(await staged()).toEqual([
      expect.objectContaining({
        outcome: expect.objectContaining({ kind: "invalid" }),
      }),
    ]);
  });

  it("still returns 400 when the outbox cannot stage a malformed body", async () => {
    outbox.simulate("offline");

    const res = await post(app, "not json");

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "MALFORMED_JSON" });
  });

  it("returns 503 when the bounce cannot be staged", async () => {
    outbox.simulate("offline");

    const res = await post(
      app,
      JSON.stringify({ ...report, type: "bounced", reason: "No mailbox" }),
    );

    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: "GATEWAY_FAILURE" });
  });
});
