import type { HandleCommand } from "@arts-and-crafts/v5/useCases/command/capabilities";
import type { GatewayFailure } from "@arts-and-crafts/v5/adapters/outbound/shapes";
import type { AppendFailure } from "@examples/shared/adapters/outbound/EventStore.InMemory.ts";
import { commandConcern } from "@examples/shared/utils/commandConcern.ts";
import type { OpenMembershipCommand } from "./command.ts";
import { decideOpenMembership } from "./decide.ts";
import type { OpenMembershipRepository } from "./repository.ts";
import type { OpenMembershipDecision } from "./decision.ts";
import { type ResultAsync, errAsync, okAsync } from "neverthrow";

export class OpenMembershipHandler implements HandleCommand<
  OpenMembershipCommand,
  ResultAsync<OpenMembershipDecision, GatewayFailure>
> {
  constructor(private readonly repository: OpenMembershipRepository) {}

  handle(command: OpenMembershipCommand): ResultAsync<OpenMembershipDecision, GatewayFailure> {
    return this.attempt(command)
      .orElse((failure) =>
        isConflictOverTheDecision(failure, command) ? this.attempt(command) : errAsync(failure),
      )
      .mapErr((failure): GatewayFailure => ({ ...failure, code: "GATEWAY_FAILURE" }));
  }

  private attempt(
    command: OpenMembershipCommand,
  ): ResultAsync<OpenMembershipDecision, AppendFailure> {
    return this.repository
      .load(command.payload.membershipId, command.payload.email)
      .andThen(({ state, versions }) => {
        const decision = decideOpenMembership(state, command);
        return decision.accepted
          ? this.repository.append(decision.events, versions).map(() => decision)
          : okAsync(decision);
      });
  }
}

function isConflictOverTheDecision(failure: AppendFailure, command: OpenMembershipCommand) {
  return (
    failure.code === "CONCURRENCY_CONFLICT" &&
    !failure.concerns.includes(commandConcern(command.id))
  );
}
