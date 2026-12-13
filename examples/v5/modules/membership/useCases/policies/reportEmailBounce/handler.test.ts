import {
  InMemoryDatasource,
  OUTBOX_TABLE,
} from "@examples/shared/adapters/outbound/InMemoryDatasource.ts";
import {
  InMemoryOutbox,
  type OutboxRow,
} from "@examples/shared/adapters/outbound/Outbox.InMemory.ts";
import { ReportEmailBounceHandler } from "./handler.ts";
import type { EmailBounced } from "./report.ts";

const bounce: EmailBounced = {
  type: "bounced",
  id: "report-1",
  idempotencyKey: "event-1",
  recipient: "jane@example.com",
  reason: "Mailbox does not exist",
  tags: { useCase: "SendVerificationEmail", correlationId: "correlation-1" },
};

describe("ReportEmailBounceHandler", () => {
  let datasource: InMemoryDatasource;
  let outbox: InMemoryOutbox;
  let handler: ReportEmailBounceHandler;

  beforeEach(() => {
    datasource = new InMemoryDatasource();
    outbox = new InMemoryOutbox(datasource);
    handler = new ReportEmailBounceHandler(outbox);
  });

  it("stages the bounce as a failure", async () => {
    await handler.handle(bounce);

    const rows = (await datasource.read<OutboxRow>(OUTBOX_TABLE)).match(
      (rows) => rows,
      (failure) => {
        throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
      },
    );
    expect(rows).toEqual([
      expect.objectContaining({
        payload: { recipient: bounce.recipient, idempotencyKey: bounce.idempotencyKey },
        metadata: { correlationId: "correlation-1", causationId: "report-1" },
        outcome: { kind: "failure", code: "EMAIL_BOUNCED", reason: bounce.reason },
      }),
    ]);
  });

  it("returns the outbox's failure when the bounce cannot be staged", async () => {
    outbox.simulate("offline");

    const failure = (await handler.handle(bounce)).match(
      () => {
        throw new Error("Expected Err, got Ok");
      },
      (failure) => failure,
    );

    expect(failure).toMatchObject({ code: "GATEWAY_FAILURE", gateway: "InMemoryOutbox" });
  });
});
