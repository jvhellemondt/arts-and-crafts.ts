import type { Context } from "hono";
import {
  parseJsonBody,
  causationIdFromHeaders,
  correlationIdFromHeaders,
} from "@arts-and-crafts/v5-hono";
import { parseSchema } from "@arts-and-crafts/v5-utils/adapters/inbound";
import type { Metadata } from "@arts-and-crafts/v5/core/shapes";
import { ResultAsync, errAsync, okAsync } from "neverthrow";
import type { OutcomeOutbox } from "@examples/shared/adapters/outbound/OutcomeOutbox.ts";
import { ReportEmailBounceHandler } from "../../handler.ts";
import { emailDeliveryReport } from "../../report.ts";

export function createReportEmailBounceHonoHandler(outbox: OutcomeOutbox) {
  const handler = new ReportEmailBounceHandler(outbox);

  return (c: Context) => {
    return ResultAsync.combine([correlationIdFromHeaders()(c), causationIdFromHeaders()(c)])
      .map((parts): Metadata => Object.assign({}, ...parts))
      .andThen((metadata) =>
        parseJsonBody(c)
          .orElse((invalid) =>
            outbox
              .stage({ ...invalid, metadata })
              .orElse(() => okAsync(undefined))
              .andThen(() => errAsync(invalid)),
          )
          .andThen((body) =>
            parseSchema(emailDeliveryReport)(body)
              .andThen((report) =>
                report.type === "bounced" ? handler.handle(report) : okAsync(undefined),
              )
              .orElse((outcome) =>
                outbox
                  .stage({ ...outcome, metadata })
                  .orElse(() => okAsync(undefined))
                  .andThen(() => errAsync(outcome)),
              ),
          ),
      )
      .match(
        () => c.body(null, 204),
        (error) => {
          if (error.kind === "failure") return c.json({ code: "GATEWAY_FAILURE" }, 503);
          return c.json({ code: error.code, reason: error.reason }, 400);
        },
      );
  };
}
