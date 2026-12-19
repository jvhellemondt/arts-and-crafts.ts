import type { MembershipOpenedV1 } from "@examples/modules/membership/core/events/v1/MembershipOpenedV1.ts";
import type { Decision } from "@arts-and-crafts/v5/useCases/command/shapes";
import type { MembershipAlreadyExists } from "./specifications/MembershipDoesNotAlreadyExist.rejection.ts";

export type OpenMembershipDecision = Decision<MembershipOpenedV1, MembershipAlreadyExists>;
