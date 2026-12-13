import type { GatewayFailure } from "../shapes/GatewayFailure.ts";

export interface StageTableRows<
  TTable extends string = string,
  TReturn = Promise<void | GatewayFailure>,
> {
  write(table: TTable, rows: unknown[]): TReturn;
}
