import type { Invalid } from "@arts-and-crafts/v5/core/shapes";
import type { Context } from "hono";
import { type ResultAsync, errAsync, okAsync } from "neverthrow";

const DEFAULT_HEADER_NAME = "x-command-id";

export interface CommandIdOptions {
  readonly headerName?: string;
}

export function commandIdFromHeaders(options: CommandIdOptions = {}) {
  return (c: Context): ResultAsync<{ commandId: string }, Invalid> => {
    const commandId = c.req.header(options.headerName ?? DEFAULT_HEADER_NAME);
    if (!commandId)
      return errAsync({
        kind: "invalid",
        code: "NO_COMMAND_ID",
        reason: "commandIdFromHeaders > no command id found in headers",
      });
    return okAsync({ commandId });
  };
}
