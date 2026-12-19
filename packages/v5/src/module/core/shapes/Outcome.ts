import type { Metadata } from "./Metadata.ts";

/**
 * The shared shape of every non-success outcome: a machine-readable `code`, a
 * human-readable `reason`, and the `metadata` of what it was met on, set by
 * whoever creates the outcome and has that metadata.
 *
 * Specialised by three tagged variants that carry different *meaning* and map
 * to different responses:
 * - `Rejection` — a valid request the domain declined (business rule said no).
 * - `Failure`   — an unexpected fault outside the domain's control (infra).
 * - `Invalid`   — a malformed request that never reached the domain.
 *
 * `Outcome`'s `kind` is any of the three tags, so code that takes any outcome
 * can still tell which one it has; each variant narrows it to its own tag,
 * which discriminates `Rejection | Failure | Invalid` at runtime. Where the
 * metadata is required, the outcome is a `WithMetadata<…>`.
 */
export interface Outcome<TCode = string> {
  readonly kind: "rejection" | "failure" | "invalid";
  readonly code: TCode;
  readonly reason: string;
  readonly metadata?: Metadata;
}
