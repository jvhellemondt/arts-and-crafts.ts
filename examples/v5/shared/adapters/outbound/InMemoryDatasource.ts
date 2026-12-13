import type {
  StageTableRows,
  LoadTableRows,
} from "@arts-and-crafts/v5/adapters/outbound/capabilities";
import type { GatewayFailure } from "@arts-and-crafts/v5/adapters/outbound/shapes";
import { type ResultAsync, okAsync } from "neverthrow";

export const EVENT_STORE_TABLE = "event_store";
export const EVENT_TAGS_TABLE = "event_tags";
export const OUTBOX_TABLE = "outbox";

export type TableName = typeof EVENT_STORE_TABLE | typeof EVENT_TAGS_TABLE | typeof OUTBOX_TABLE;

export class InMemoryDatasource
  implements
    StageTableRows<TableName, ResultAsync<void, GatewayFailure>>,
    LoadTableRows<TableName, ResultAsync<unknown[], GatewayFailure>>
{
  private readonly tables = new Map<TableName, unknown[]>();

  private rowsFor(table: TableName): unknown[] {
    if (!this.tables.has(table)) this.tables.set(table, []);
    return this.tables.get(table)!;
  }

  read<TRow = unknown>(table: TableName): ResultAsync<TRow[], GatewayFailure> {
    return okAsync(this.rowsFor(table) as TRow[]);
  }

  write(table: TableName, rows: unknown[]): ResultAsync<void, GatewayFailure> {
    this.rowsFor(table).push(...rows);
    return okAsync(undefined);
  }
}
