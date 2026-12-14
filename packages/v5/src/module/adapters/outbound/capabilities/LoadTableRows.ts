import type { GatewayFailure } from "../shapes/GatewayFailure.ts";

export interface LoadTableRows<
  TTable extends string = string,
  TReturn = Promise<unknown[] | GatewayFailure>,
> {
  read(table: TTable): TReturn;
}
