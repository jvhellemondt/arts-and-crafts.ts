import type { z } from "zod";
import { openMembershipCommandPayload } from "../../command.ts";

export const schema = openMembershipCommandPayload.omit({ membershipId: true });

export type SchemaPayload = z.output<typeof schema>;
