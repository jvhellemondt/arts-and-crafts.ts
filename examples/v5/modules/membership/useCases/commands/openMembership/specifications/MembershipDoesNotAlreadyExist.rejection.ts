import type { Rejection, WithMetadata } from "@arts-and-crafts/v5/core/shapes";

export interface MembershipAlreadyExists extends WithMetadata<
  Rejection<"MEMBERSHIP_ALREADY_EXISTS">
> {
  reason: "Membership already exists";
}
