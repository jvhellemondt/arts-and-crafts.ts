import { MetadataSchema } from "./Metadata.schema.ts";

describe("MetadataSchema", () => {
  const metadata = { correlationId: "correlation-1", causationId: "causation-1" };

  it.each(["correlationId", "causationId"] as const)("requires %s", (key) => {
    const { [key]: _omitted, ...rest } = metadata;

    expect(MetadataSchema.safeParse(rest).success).toBe(false);
  });

  it("strips keys it does not declare, so domain provenance stays off the wire", () => {
    const parsed = MetadataSchema.parse({ ...metadata, commandId: "command-1" });

    expect(parsed).toEqual(metadata);
  });
});
