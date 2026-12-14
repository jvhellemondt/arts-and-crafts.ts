import type { Metadata } from "../../../core/shapes/Metadata.ts";

export type OutcomeContext = {
  readonly payload: unknown;
  readonly metadata: Metadata;
};
