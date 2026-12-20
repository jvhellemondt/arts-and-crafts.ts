import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { err, ok } from "neverthrow";
import { commandIdFromHeaders } from "./commandIdFromHeaders.ts";

const buildEvent = (headers: APIGatewayProxyEventV2["headers"] | undefined) =>
  ({ headers }) as Pick<APIGatewayProxyEventV2, "headers">;

const NO_COMMAND_ID = err({
  kind: "invalid",
  code: "NO_COMMAND_ID",
  reason: "commandIdFromHeaders > no command id found in headers",
});

describe("commandIdFromHeaders", () => {
  it("returns the x-command-id header value when present", async () => {
    const result = await commandIdFromHeaders()(buildEvent({ "x-command-id": "123" }));
    expect(result).toEqual(ok({ commandId: "123" }));
  });

  it("is invalid when the header is absent", async () => {
    expect(await commandIdFromHeaders()(buildEvent({}))).toEqual(NO_COMMAND_ID);
  });

  it("is invalid when the header is empty", async () => {
    expect(await commandIdFromHeaders()(buildEvent({ "x-command-id": "" }))).toEqual(NO_COMMAND_ID);
  });

  it("is invalid when the event carries no headers", async () => {
    expect(await commandIdFromHeaders()(buildEvent(undefined))).toEqual(NO_COMMAND_ID);
  });

  it("uses a custom header name when provided", async () => {
    const result = await commandIdFromHeaders({ headerName: "idempotency-key" })(
      buildEvent({ "idempotency-key": "custom" }),
    );
    expect(result).toEqual(ok({ commandId: "custom" }));
  });
});
