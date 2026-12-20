import type { StreamKey } from "@arts-and-crafts/v5/adapters/outbound/shapes";
import { createStreamKey } from "./createStreamKey.ts";

export const ANCHOR_COMMAND = "Command";

export function commandConcern(commandId: string): StreamKey {
  return createStreamKey(ANCHOR_COMMAND, commandId);
}
