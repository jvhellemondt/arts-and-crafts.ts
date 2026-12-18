import { InMemoryCheckpointStore } from "./CheckpointStore.InMemory.ts";

describe("InMemoryCheckpointStore", () => {
  let store: InMemoryCheckpointStore;

  const loadCheckpoint = async () =>
    (await store.loadCheckpoint()).match(
      (checkpoint) => checkpoint,
      (failure) => {
        throw new Error(`Expected Ok, got Err: ${JSON.stringify(failure)}`);
      },
    );

  beforeEach(() => {
    store = new InMemoryCheckpointStore();
  });

  it("starts at position 0", async () => {
    expect(await loadCheckpoint()).toBe(0);
  });

  it("returns the position it was advanced to", async () => {
    await store.advanceCheckpoint(7);

    expect(await loadCheckpoint()).toBe(7);
  });

  describe("when offline", () => {
    beforeEach(() => {
      store.simulate("offline");
    });

    it("reports the fault it is simulating", () => {
      expect(store.isSimulating).toBe(true);
      expect(store.activeFault).toBe("offline");
    });

    it("fails to load and to advance", async () => {
      expect((await store.loadCheckpoint()).isErr()).toBe(true);
      expect((await store.advanceCheckpoint(3)).isErr()).toBe(true);
    });

    it("does not move while offline", async () => {
      await store.advanceCheckpoint(3);
      store.restore();

      expect(store.isSimulating).toBe(false);
      expect(store.activeFault).toBeUndefined();
      expect(await loadCheckpoint()).toBe(0);
    });
  });
});
