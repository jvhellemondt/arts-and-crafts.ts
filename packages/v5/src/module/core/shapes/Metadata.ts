export interface Metadata {
  readonly correlationId: string;
  readonly causationId: string;
  [key: string]: unknown;
}
