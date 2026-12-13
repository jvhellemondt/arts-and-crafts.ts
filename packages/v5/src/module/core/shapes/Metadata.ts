export interface Metadata {
  readonly correlationId: string;
  readonly causationId: string;
  readonly tenantId?: string;
  readonly actorId?: string;
  [key: string]: unknown;
}
