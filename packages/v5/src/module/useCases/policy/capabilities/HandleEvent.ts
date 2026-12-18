export interface HandleEvent<TEvent, TResult = Promise<void>> {
  handle(event: TEvent): TResult;
}
