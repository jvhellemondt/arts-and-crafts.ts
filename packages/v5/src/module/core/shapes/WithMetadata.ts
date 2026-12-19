import type { Metadata } from "./Metadata.ts";

export type WithMetadata<T = object> = {
  readonly metadata: Metadata;
} & T;
