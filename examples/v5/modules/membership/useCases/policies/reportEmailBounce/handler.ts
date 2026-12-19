import type { GatewayFailure } from "@arts-and-crafts/v5/adapters/outbound/shapes";
import type { HandleEvent } from "@arts-and-crafts/v5/useCases/policy/capabilities";
import type { Outbox } from "@examples/shared/adapters/outbound/Outbox.ts";
import type { ResultAsync } from "neverthrow";
import type { EmailBounced } from "./report.ts";

export class ReportEmailBounceHandler implements HandleEvent<
  EmailBounced,
  ResultAsync<void, GatewayFailure>
> {
  constructor(private readonly outbox: Outbox) {}

  handle(report: EmailBounced): ResultAsync<void, GatewayFailure> {
    return this.outbox.stage({
      kind: "failure",
      code: "EMAIL_BOUNCED",
      reason: report.reason,
      metadata: { correlationId: report.tags.correlationId, causationId: report.id },
    });
  }
}
