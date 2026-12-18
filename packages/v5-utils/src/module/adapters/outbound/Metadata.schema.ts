import type { Metadata } from "@arts-and-crafts/v5/core/shapes";
import * as z from "zod";

export const MetadataSchema = z.object({
  correlationId: z
    .string()
    .meta({ description: "Correlates a flow across services (end-to-end)." }),
  causationId: z.string().meta({
    description: "Generic tracing pointer to the immediate cause (often previous message id).",
  }),
});

export type RequiredMetadata = Pick<Metadata, "correlationId" | "causationId">;
