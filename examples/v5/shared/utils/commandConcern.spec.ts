import { describe, expect, it } from "vitest";
import { commandConcern } from "./commandConcern.ts";

describe("commandConcern", () => {
  it("anchors a command id under Command", () => {
    expect(commandConcern("command-1")).toBe("Command#command-1");
  });
});
