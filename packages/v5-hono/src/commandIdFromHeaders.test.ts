import { type Context, Hono } from "hono";
import { commandIdFromHeaders } from "./commandIdFromHeaders.ts";

describe("commandIdFromHeaders", () => {
  let app: Hono;

  beforeEach(() => {
    app = new Hono();
  });

  function buildEndpoint(fn: ReturnType<typeof commandIdFromHeaders>) {
    app.post("/", async (c: Context) =>
      fn(c).match(
        (data) => c.json(data),
        (invalid) => c.json(invalid, 400),
      ),
    );
  }

  const NO_COMMAND_ID = {
    kind: "invalid",
    code: "NO_COMMAND_ID",
    reason: "commandIdFromHeaders > no command id found in headers",
  };

  it("returns the x-command-id header value when present", async () => {
    buildEndpoint(commandIdFromHeaders());
    const res = await app.request("/", { method: "POST", headers: { "x-command-id": "123" } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ commandId: "123" });
  });

  it("is invalid when the header is absent", async () => {
    buildEndpoint(commandIdFromHeaders());
    const res = await app.request("/", { method: "POST" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(NO_COMMAND_ID);
  });

  it("is invalid when the header is empty", async () => {
    buildEndpoint(commandIdFromHeaders());
    const res = await app.request("/", { method: "POST", headers: { "x-command-id": "" } });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(NO_COMMAND_ID);
  });

  it("uses a custom header name when provided", async () => {
    buildEndpoint(commandIdFromHeaders({ headerName: "idempotency-key" }));
    const res = await app.request("/", {
      method: "POST",
      headers: { "idempotency-key": "custom" },
    });
    expect(await res.json()).toEqual({ commandId: "custom" });
  });
});
