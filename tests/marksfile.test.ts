import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// loadMarks, saveMarks and replaceMarks against a stubbed backend — the paths
// that decide whether a bad moment reading marks.json turns into a write that
// destroys it. store.ts keeps its failure state in the module, so every test
// gets a fresh copy.

const invoke = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invoke(...args),
}));

const PIN = { id: "w1", name: "Spring", lat: 45, lng: -120, t: 1 };
const FILE = JSON.stringify({ waypoints: [PIN], tracks: [], plans: [], kits: [], roster: [], comms: null });

async function freshStore() {
  vi.resetModules();
  (window as any).__TAURI_INTERNALS__ = {};
  return await import("../src/store");
}

/** A promise you settle by hand, to hold a read open across a write. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

beforeEach(() => {
  invoke.mockReset();
  // Not every test environment provides it; store.ts copes either way.
  try {
    localStorage.clear();
  } catch {
    /* none to clear */
  }
});

afterEach(() => {
  delete (window as any).__TAURI_INTERNALS__;
});

describe("a failed read", () => {
  it("blocks writes, even after a later read succeeds", async () => {
    const store = await freshStore();
    // Startup: the read fails, so the Marks panel is holding no pins.
    invoke.mockRejectedValueOnce(new Error("EIO"));
    expect((await store.loadMarks()).waypoints).toEqual([]);
    expect(store.marksUnreadable()).toBe(true);

    // Readiness re-reads and this time it works...
    invoke.mockResolvedValueOnce(FILE);
    expect((await store.loadMarks()).waypoints).toHaveLength(1);

    // ...but the Marks panel still holds the empty list from startup, and its
    // next save would write that over the real pin.
    expect(store.marksUnreadable()).toBe(true);
    await expect(store.updateMarks({ waypoints: [] })).rejects.toThrow(/Not saving/);
    expect(invoke).not.toHaveBeenCalledWith("write_marks", expect.anything());
  });

  it("after a good read, a failed one hands back what is held rather than nothing", async () => {
    const store = await freshStore();
    invoke.mockResolvedValueOnce(FILE);
    await store.loadMarks();
    invoke.mockRejectedValueOnce(new Error("EIO"));
    expect((await store.loadMarks()).waypoints).toHaveLength(1);
    expect(store.marksUnreadable()).toBe(false);
  });
});

describe("replaceMarks — the restore", () => {
  it("is allowed after a failed read, and clears the failure once written", async () => {
    const store = await freshStore();
    invoke.mockRejectedValueOnce(new Error("EIO"));
    await store.loadMarks();
    invoke.mockResolvedValueOnce(undefined);
    await store.replaceMarks(store.normalize(JSON.parse(FILE)));
    expect(invoke).toHaveBeenLastCalledWith("write_marks", expect.anything());
    expect(store.marksUnreadable()).toBe(false);
    expect(store.currentMarks().waypoints).toHaveLength(1);
  });

  it("leaves everything as it was when the write fails", async () => {
    const store = await freshStore();
    invoke.mockRejectedValueOnce(new Error("EIO"));
    await store.loadMarks();
    invoke.mockRejectedValueOnce(new Error("disk full"));
    await expect(store.replaceMarks(store.normalize(JSON.parse(FILE)))).rejects.toThrow();
    expect(store.marksUnreadable()).toBe(true);
    expect(store.currentMarks().waypoints).toEqual([]);
  });
});

describe("a read that overlaps a write", () => {
  it("does not put the older file back over what was just saved", async () => {
    const store = await freshStore();
    invoke.mockResolvedValueOnce(FILE);
    await store.loadMarks();

    // Readiness starts a read; before it lands, a pin is dropped.
    const slow = deferred<string>();
    invoke.mockReturnValueOnce(slow.promise);
    const reading = store.loadMarks();
    invoke.mockResolvedValueOnce(undefined);
    const two = [PIN, { ...PIN, id: "w2" }];
    await store.updateMarks({ waypoints: two });

    // The read returns the file as it was before the write.
    slow.resolve(FILE);
    expect((await reading).waypoints).toHaveLength(2);
    expect(store.currentMarks().waypoints).toHaveLength(2);
  });
});

describe("guards on time and elevation", () => {
  it("keeps a pin whose time cannot be formatted, minus the time", async () => {
    // 1e16 used to reach toISOString and kill GPX export. Dropping the whole pin
    // for it would delete the pin from disk on the next save; the time is the
    // only part that is wrong.
    const { normalize } = await freshStore();
    const [w] = normalize({ waypoints: [{ ...PIN, t: 1e16 }] }).waypoints;
    expect(w).toMatchObject({ id: "w1", name: "Spring", lat: 45, lng: -120 });
    expect(w.t).toBeUndefined();
  });

  it("keeps a pin with no time at all — nothing needs one", async () => {
    const { normalize } = await freshStore();
    const { t: _t, ...noTime } = PIN;
    expect(normalize({ waypoints: [noTime] }).waypoints).toHaveLength(1);
  });

  it("strips an elevation that is not a number and keeps the track", async () => {
    const { normalize } = await freshStore();
    const tr = (ele: unknown) => ({ id: "t1", name: "Walk", t: 1, pts: [[-120, 45, ele], [-120.1, 45.1, 300]] });
    const [bad] = normalize({ tracks: [tr("</ele><wpt>")] }).tracks;
    expect(bad.pts).toEqual([[-120, 45], [-120.1, 45.1, 300]]);
    // JSON turns a missing elevation into null; that is still a good point.
    expect(normalize({ tracks: [tr(null)] }).tracks).toHaveLength(1);
    expect(normalize({ tracks: [tr(312.5)] }).tracks[0].pts[0]).toEqual([-120, 45, 312.5]);
  });

  it("still drops a point with no usable position", async () => {
    const { normalize } = await freshStore();
    expect(normalize({ tracks: [{ id: "t1", name: "Walk", pts: [["x", 45]] }] }).tracks).toEqual([]);
  });
});

describe("a restore in flight", () => {
  it("lets only the restore write while the failure is armed", async () => {
    const store = await freshStore();
    invoke.mockRejectedValueOnce(new Error("EIO"));
    await store.loadMarks();
    expect(store.marksUnreadable()).toBe(true);

    // The restore's write is held open; meanwhile a panel that loaded during
    // the failure tries to save its empty slice.
    const write = deferred<void>();
    invoke.mockImplementationOnce(() => write.promise);
    const restoring = store.replaceMarks(store.normalize(JSON.parse(FILE)));
    await expect(store.updateMarks({ waypoints: [] })).rejects.toThrow(/Not saving/);

    write.resolve();
    await restoring;
    expect(store.marksUnreadable()).toBe(false);
    expect(invoke).toHaveBeenCalledTimes(2); // the failed read and the restore
  });

  it("is not re-locked by a failed read that lands while it is writing", async () => {
    const store = await freshStore();
    invoke.mockRejectedValueOnce(new Error("EIO"));
    await store.loadMarks();

    // Readiness starts a read before the restore...
    let failRead!: (e: Error) => void;
    invoke.mockImplementationOnce(() => new Promise((_, rej) => (failRead = rej)));
    const reading = store.loadMarks();
    // ...the restore starts writing...
    const write = deferred<void>();
    invoke.mockImplementationOnce(() => write.promise);
    const restoring = store.replaceMarks(store.normalize(JSON.parse(FILE)));
    // ...and the read fails before the write lands.
    failRead(new Error("EIO"));
    const got = await reading;
    write.resolve();
    await restoring;

    expect(got.waypoints).toHaveLength(1);
    expect(store.marksUnreadable()).toBe(false);
    invoke.mockResolvedValueOnce(undefined);
    await expect(store.updateMarks({ waypoints: [] })).resolves.toBeUndefined();
  });
});
