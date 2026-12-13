import { z } from "zod";

const reportFields = {
  id: z.string().min(1),
  idempotencyKey: z.string().min(1),
  recipient: z.string().min(1),
  tags: z.object({
    useCase: z.string().min(1),
    correlationId: z.string().min(1),
  }),
};

export const emailDeliveryReport = z.discriminatedUnion("type", [
  z.object({ type: z.literal("delivered"), ...reportFields }),
  z.object({ type: z.literal("bounced"), reason: z.string().min(1), ...reportFields }),
]);

export type EmailDeliveryReport = z.output<typeof emailDeliveryReport>;

export type EmailBounced = Extract<EmailDeliveryReport, { type: "bounced" }>;
