import type { EmailMessage } from "./EmailGateway.ts";
import { InMemoryEmailGateway } from "./EmailGateway.ts";

const makeMessage = (overrides: Partial<EmailMessage> = {}): EmailMessage => ({
  to: "jane@example.com",
  subject: "Verify your email",
  body: "Hi Jane, click to verify.",
  idempotencyKey: "01HXX-IDEMP-KEY",
  tags: { useCase: "SendVerificationEmail", correlationId: "01HXX-CORRELATION" },
  ...overrides,
});

describe("InMemoryEmailGateway", () => {
  let gateway: InMemoryEmailGateway;

  beforeEach(() => {
    gateway = new InMemoryEmailGateway();
  });

  it("starts with nothing sent", () => {
    expect(gateway.sent).toEqual([]);
  });

  it("records the message it sends", async () => {
    const message = makeMessage();

    const result = await gateway.send(message);

    expect(result.isOk()).toBe(true);
    expect(gateway.sent).toEqual([message]);
  });

  it("sends a message once per idempotency key", async () => {
    await gateway.send(makeMessage());
    await gateway.send(makeMessage({ body: "a retry" }));
    await gateway.send(makeMessage({ idempotencyKey: "01HXX-OTHER-KEY" }));

    expect(gateway.sent.map((message) => message.idempotencyKey)).toEqual([
      "01HXX-IDEMP-KEY",
      "01HXX-OTHER-KEY",
    ]);
  });

  describe("when offline", () => {
    beforeEach(() => {
      gateway.simulate("offline");
    });

    it("reports the fault it is simulating", () => {
      expect(gateway.isSimulating).toBe(true);
      expect(gateway.activeFault).toBe("offline");
    });

    it("returns a GatewayFailure and sends nothing", async () => {
      const failure = (await gateway.send(makeMessage())).match(
        () => {
          throw new Error("Expected Err, got Ok");
        },
        (failure) => failure,
      );

      expect(failure).toMatchObject({ code: "GATEWAY_FAILURE", gateway: "InMemoryEmailGateway" });
      expect(gateway.sent).toEqual([]);
    });

    it("sends again once restored", async () => {
      gateway.restore();

      await gateway.send(makeMessage());

      expect(gateway.isSimulating).toBe(false);
      expect(gateway.activeFault).toBeUndefined();
      expect(gateway.sent).toHaveLength(1);
    });
  });
});
