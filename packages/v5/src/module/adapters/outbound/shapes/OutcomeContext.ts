import type { Metadata } from "../../../core/shapes/Metadata.ts";

export type OutcomeContext = {
  readonly useCase: string;
  readonly payload: unknown;
  readonly metadata: Metadata;
};
