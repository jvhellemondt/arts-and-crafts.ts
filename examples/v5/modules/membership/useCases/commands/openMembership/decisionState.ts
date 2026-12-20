import type { StreamKey } from "@arts-and-crafts/v5/adapters/outbound/shapes";

export type DecisionState =
  | {
      status: "initial";
      id: string;
    }
  | {
      status: "open";
      id: string;
      name: string;
      email: string;
    };

export type LoadedDecisionState = {
  readonly state: DecisionState;
  readonly versions: Record<StreamKey, number>;
};
