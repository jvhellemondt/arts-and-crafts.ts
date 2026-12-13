import type {
  AdvanceCheckpoint,
  LoadCheckpoint,
  LoadEventsFrom,
} from "@arts-and-crafts/v5/adapters/outbound/capabilities";
import type { GatewayFailure, StoredEvent } from "@arts-and-crafts/v5/adapters/outbound/shapes";
import type { MembershipEventV1 } from "@examples/modules/membership/core/events/index.ts";
import type { EmailGateway } from "@examples/shared/adapters/outbound/EmailGateway.ts";
import type { OutcomeOutbox } from "@examples/shared/adapters/outbound/OutcomeOutbox.ts";
import { type ResultAsync, errAsync, okAsync } from "neverthrow";
import { v7 as uuidv7 } from "uuid";
import { SendVerificationEmailHandler } from "../../handler.ts";

type Checkpoints = LoadCheckpoint<ResultAsync<number, GatewayFailure>> &
  AdvanceCheckpoint<ResultAsync<void, GatewayFailure>>;

export function createSendVerificationEmailSubscription(
  events: LoadEventsFrom<
    MembershipEventV1,
    ResultAsync<StoredEvent<MembershipEventV1>[], GatewayFailure>
  >,
  checkpoints: Checkpoints,
  email: EmailGateway,
  outbox: OutcomeOutbox,
  batchSize = 100,
) {
  const handler = new SendVerificationEmailHandler(email);

  const process = ({ event, globalPosition }: StoredEvent<MembershipEventV1>) =>
    (event.type === "MembershipOpened.v1" ? handler.handle(event) : okAsync(undefined))
      .andThen(() => checkpoints.advanceCheckpoint(globalPosition))
      .orElse((failure) =>
        outbox
          .stage(failure, {
            payload: event.payload,
            metadata: { ...event.metadata, causationId: event.id },
          })
          .orElse(() => okAsync(undefined))
          .andThen(() => errAsync(failure)),
      );

  return (): ResultAsync<void, GatewayFailure> =>
    checkpoints
      .loadCheckpoint()
      .andThen((checkpoint) => events.loadFrom(checkpoint + 1, batchSize))
      .orElse((failure) =>
        outbox
          .stage(failure, {
            payload: null,
            metadata: { correlationId: uuidv7(), causationId: uuidv7() },
          })
          .orElse(() => okAsync(undefined))
          .andThen(() => errAsync(failure)),
      )
      .andThen((batch) =>
        batch.reduce<ResultAsync<void, GatewayFailure>>(
          (previous, stored) => previous.andThen(() => process(stored)),
          okAsync(undefined),
        ),
      );
}
