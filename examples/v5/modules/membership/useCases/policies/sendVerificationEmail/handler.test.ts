import type { MembershipOpenedV1 } from "@examples/modules/membership/core/events/v1/MembershipOpenedV1.ts";
import { InMemoryEmailGateway } from "@examples/shared/adapters/outbound/EmailGateway.ts";
import { randomUUID } from "node:crypto";
import { SendVerificationEmailHandler } from "./handler.ts";

const makeEvent = (): MembershipOpenedV1 => ({
  kind: "domain",
  type: "MembershipOpened.v1",
  id: randomUUID(),
  concerns: [],
  payload: { membershipId: randomUUID(), name: "Jane Doe", email: "jane@example.com" },
  commandId: randomUUID(),
  commandType: "OpenMembership",
  timestamp: Date.now(),
  metadata: { correlationId: randomUUID(), causationId: randomUUID() },
});

describe("SendVerificationEmailHandler", () => {
  let gateway: InMemoryEmailGateway;
  let handler: SendVerificationEmailHandler;

  beforeEach(() => {
    gateway = new InMemoryEmailGateway();
    handler = new SendVerificationEmailHandler(gateway);
  });

  it("sends the verification email to the member who opened the membership", async () => {
    const event = makeEvent();

    await handler.handle(event);

    expect(gateway.sent).toEqual([
      {
        to: event.payload.email,
        subject: "Please verify your email",
        body: `Hi ${event.payload.name}, click to verify your email.`,
        idempotencyKey: event.id,
        tags: { useCase: "SendVerificationEmail", correlationId: event.metadata.correlationId },
      },
    ]);
  });

  it("returns the gateway's failure when the email cannot be sent", async () => {
    gateway.simulate("offline");

    const failure = (await handler.handle(makeEvent())).match(
      () => {
        throw new Error("Expected Err, got Ok");
      },
      (failure) => failure,
    );

    expect(failure).toMatchObject({ code: "GATEWAY_FAILURE", gateway: "InMemoryEmailGateway" });
  });
});
