import type { GatewayFailure } from "@arts-and-crafts/v5/adapters/outbound/shapes";
import type { HandleEvent } from "@arts-and-crafts/v5/useCases/policy/capabilities";
import type { EmailGateway } from "@examples/shared/adapters/outbound/EmailGateway.ts";
import type { MembershipOpenedV1 } from "@examples/modules/membership/core/events/v1/MembershipOpenedV1.ts";
import type { ResultAsync } from "neverthrow";

export const SEND_VERIFICATION_EMAIL = "SendVerificationEmail";

export class SendVerificationEmailHandler implements HandleEvent<
  MembershipOpenedV1,
  ResultAsync<void, GatewayFailure>
> {
  constructor(private readonly email: EmailGateway) {}

  handle(event: MembershipOpenedV1): ResultAsync<void, GatewayFailure> {
    return this.email.send({
      to: event.payload.email,
      subject: "Please verify your email",
      body: `Hi ${event.payload.name}, click to verify your email.`,
      idempotencyKey: event.id,
      tags: { useCase: SEND_VERIFICATION_EMAIL, correlationId: event.metadata.correlationId },
    });
  }
}
