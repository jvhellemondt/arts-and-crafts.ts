import type { HandleCommand } from "@arts-and-crafts/v5/useCases/command/capabilities";
import type { GatewayFailure } from "@arts-and-crafts/v5/adapters/outbound/shapes";
import type { OpenMembershipCommand } from "./command.ts";
import { decideOpenMembership } from "./decide.ts";
import type { OpenMembershipRepository } from "./repository.ts";
import type { OpenMembershipDecision } from "./decision.ts";
import { type ResultAsync, okAsync } from "neverthrow";

export class OpenMembershipHandler implements HandleCommand<
  OpenMembershipCommand,
  ResultAsync<OpenMembershipDecision, GatewayFailure>
> {
  constructor(private readonly repository: OpenMembershipRepository) {}

  handle(command: OpenMembershipCommand): ResultAsync<OpenMembershipDecision, GatewayFailure> {
    return this.repository
      .load(command.payload.membershipId, command.payload.email)
      .map((state) => decideOpenMembership(state, command))
      .andThen((decision) =>
        decision.accepted
          ? this.repository.append(decision.events).map(() => decision)
          : okAsync(decision),
      );
  }
}
