import { randomUUID } from "node:crypto";
import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { InMemoryEventStore } from "@examples/shared/adapters/outbound/EventStore.InMemory.ts";
import {
  InMemoryOutbox,
  type OutboxRow,
} from "@examples/shared/adapters/outbound/Outbox.InMemory.ts";
import {
  InMemoryDatasource,
  OUTBOX_TABLE,
} from "@examples/shared/adapters/outbound/InMemoryDatasource.ts";
import type { MembershipEventV1 } from "@examples/modules/membership/core/events/index.ts";
import { createOpenMembershipLambdaHandler } from "./lambda.ts";

const VALID_PAYLOAD = { name: "Alice", email: "alice@example.com" };

function buildEvent(
  body: unknown,
  commandId: string | null = randomUUID(),
): APIGatewayProxyEventV2 {
  return {
    headers: {
      "x-correlation-id": "correlation-1",
      ...(commandId === null ? {} : { "x-command-id": commandId }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  } as unknown as APIGatewayProxyEventV2;
}

describe("createOpenMembershipLambdaHandler", () => {
  let datasource: InMemoryDatasource;
  let eventStore: InMemoryEventStore<MembershipEventV1>;
  let outbox: InMemoryOutbox;
  let invoke: ReturnType<typeof createOpenMembershipLambdaHandler>;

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
    invoke = createOpenMembershipLambdaHandler(eventStore, outbox);
  });

  it("returns 202 with the new membership id on success, staging nothing", async () => {
    const res = await invoke(buildEvent(VALID_PAYLOAD));
    expect(res.statusCode).toBe(202);
    const body = JSON.parse(res.body as string);
    expect(body.accepted).toBe(true);
    expect(typeof body.id).toBe("string");
    expect(await staged()).toEqual([]);
  });

  it("returns 409 when a membership with the same email already exists, staging the rejection", async () => {
    await invoke(buildEvent(VALID_PAYLOAD));
    const res = await invoke(buildEvent(VALID_PAYLOAD));
    expect(res.statusCode).toBe(409);
    expect(JSON.parse(res.body as string)).toMatchObject({ code: "MEMBERSHIP_ALREADY_EXISTS" });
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

  it("still returns 409 when the outbox cannot stage the rejection", async () => {
    await invoke(buildEvent(VALID_PAYLOAD));
    outbox.simulate("offline");
    const res = await invoke(buildEvent(VALID_PAYLOAD));
    expect(res.statusCode).toBe(409);
    expect(JSON.parse(res.body as string)).toMatchObject({ code: "MEMBERSHIP_ALREADY_EXISTS" });
  });

  it("returns 400 when the payload fails schema validation, staging it", async () => {
    const body = { name: "Alice", email: "not-an-email" };
    const res = await invoke(buildEvent(body));
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body as string)).toMatchObject({ code: "PARSE_FAILED" });
    expect(await staged()).toEqual([
      expect.objectContaining({
        outcome: expect.objectContaining({
          kind: "invalid",
          metadata: expect.objectContaining({ correlationId: "correlation-1" }),
        }),
      }),
    ]);
  });

  it("returns 400 when the body is absent, staging it", async () => {
    const res = await invoke(buildEvent(undefined));
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body as string)).toMatchObject({ code: "NO_BODY" });
    expect(await staged()).toEqual([
      expect.objectContaining({
        outcome: expect.objectContaining({ kind: "invalid" }),
      }),
    ]);
  });

  it("returns 503 when the event store is offline, staging the failure", async () => {
    eventStore.simulate("offline");
    const res = await invoke(buildEvent(VALID_PAYLOAD));
    expect(res.statusCode).toBe(503);
    expect(JSON.parse(res.body as string)).toMatchObject({ code: "GATEWAY_FAILURE" });
    expect(await staged()).toEqual([
      expect.objectContaining({
        outcome: expect.objectContaining({ kind: "failure" }),
      }),
    ]);
  });

  it("still returns 400 when the outbox cannot stage the invalid outcome", async () => {
    outbox.simulate("offline");
    const res = await invoke(buildEvent({ name: "Alice" }));
    expect(res.statusCode).toBe(400);
  });

  it("still returns 400 when the outbox cannot stage a missing body", async () => {
    outbox.simulate("offline");
    const res = await invoke(buildEvent(undefined));
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body as string)).toMatchObject({ code: "NO_BODY" });
  });

  it("returns 400 when the event carries no headers, as the command id is missing", async () => {
    const res = await invoke({
      body: JSON.stringify(VALID_PAYLOAD),
    } as unknown as APIGatewayProxyEventV2);
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body as string)).toMatchObject({ code: "NO_COMMAND_ID" });
  });

  it("returns 400 when the command id is missing, staging it", async () => {
    const res = await invoke(buildEvent(VALID_PAYLOAD, null));
    expect(res.statusCode).toBe(400);
    expect(await staged()).toEqual([
      expect.objectContaining({
        outcome: expect.objectContaining({ kind: "invalid", code: "NO_COMMAND_ID" }),
      }),
    ]);
  });

  it("answers a retried command with the recorded membership id, appending nothing", async () => {
    const commandId = randomUUID();
    const first = await invoke(buildEvent(VALID_PAYLOAD, commandId));
    const appendSpy = vi.spyOn(eventStore, "append");
    const res = await invoke(buildEvent(VALID_PAYLOAD, commandId));
    expect(res.statusCode).toBe(202);
    expect(JSON.parse(res.body as string)).toEqual(JSON.parse(first.body as string));
    expect(appendSpy).not.toHaveBeenCalled();
    expect(await staged()).toEqual([]);
  });

  it("accepts a retried command whose first attempt failed", async () => {
    const commandId = randomUUID();
    eventStore.simulate("offline");
    await invoke(buildEvent(VALID_PAYLOAD, commandId));
    eventStore.restore();
    const res = await invoke(buildEvent(VALID_PAYLOAD, commandId));
    expect(res.statusCode).toBe(202);
  });

  it("stages the rejection once when a rejected command is retried", async () => {
    await invoke(buildEvent(VALID_PAYLOAD));
    const commandId = randomUUID();
    await invoke(buildEvent(VALID_PAYLOAD, commandId));
    const res = await invoke(buildEvent(VALID_PAYLOAD, commandId));
    expect(res.statusCode).toBe(409);
    expect(await staged()).toEqual([
      expect.objectContaining({
        id: `Rejection#${commandId}`,
        outcome: expect.objectContaining({ kind: "rejection", code: "MEMBERSHIP_ALREADY_EXISTS" }),
      }),
    ]);
  });
});
