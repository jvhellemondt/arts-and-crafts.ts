import type { Metadata, Rejection } from "@arts-and-crafts/v5/core/shapes";

export interface MembershipAlreadyExists extends Rejection<"MEMBERSHIP_ALREADY_EXISTS"> {
  reason: "Membership already exists";
  readonly metadata: Metadata;
}
