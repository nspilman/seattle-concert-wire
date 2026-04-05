import { describe, it, expect } from "vitest";
import { SourceRegistry, type SourceAdapter, type FetchResult, type NormalizedEvent } from "../types";

function makeMockAdapter(
  name: string,
  priority: number,
  events: NormalizedEvent[] = []
): SourceAdapter<NormalizedEvent> {
  return {
    name,
    priority,
    fetchConfig: { kind: "api", baseUrl: "https://mock.test", auth: { kind: "none" } },
    async fetch(): Promise<FetchResult> {
      return { kind: "json", data: events, url: "https://mock.test", fetchedAt: new Date() };
    },
    parse(raw: FetchResult): NormalizedEvent[] {
      if (raw.kind !== "json") throw new Error("Expected JSON");
      return raw.data as NormalizedEvent[];
    },
    normalize(evts: NormalizedEvent[]): NormalizedEvent[] {
      return evts;
    },
  };
}

describe("SourceRegistry", () => {
  it("should register and retrieve adapters by name", () => {
    const registry = new SourceRegistry();
    const adapter = makeMockAdapter("test-source", 5);
    registry.register(adapter);

    expect(registry.get("test-source")).toBe(adapter);
  });

  it("should return undefined for unregistered name", () => {
    const registry = new SourceRegistry();
    expect(registry.get("nonexistent")).toBeUndefined();
  });

  it("should list all registered adapters", () => {
    const registry = new SourceRegistry();
    registry.register(makeMockAdapter("source-a", 5));
    registry.register(makeMockAdapter("source-b", 3));

    const all = registry.getAll();
    expect(all).toHaveLength(2);
    expect(all.map((a) => a.name).sort()).toEqual(["source-a", "source-b"]);
  });

  it("should list all registered names", () => {
    const registry = new SourceRegistry();
    registry.register(makeMockAdapter("songkick", 5));
    registry.register(makeMockAdapter("bandsintown", 4));

    expect(registry.getNames().sort()).toEqual(["bandsintown", "songkick"]);
  });

  it("should overwrite adapter when registering with same name", () => {
    const registry = new SourceRegistry();
    const first = makeMockAdapter("test", 5);
    const second = makeMockAdapter("test", 10);

    registry.register(first);
    registry.register(second);

    expect(registry.getAll()).toHaveLength(1);
    expect(registry.get("test")?.priority).toBe(10);
  });

  it("should processSource by calling fetch→parse→normalize in sequence", async () => {
    const registry = new SourceRegistry();
    const mockEvent: NormalizedEvent = {
      sourceId: "test:1",
      sourceName: "test",
      title: "Test Event",
      artists: ["Artist"],
      venue: { name: "Venue", city: "City" },
      eventDate: "2026-05-01",
    };
    const adapter = makeMockAdapter("test", 5, [mockEvent]);
    registry.register(adapter);

    const result = await registry.processSource(adapter);
    expect(result).toHaveLength(1);
    expect(result[0].title).toBe("Test Event");
  });

  it("should propagate errors from processSource", async () => {
    const registry = new SourceRegistry();
    const failingAdapter: SourceAdapter<never> = {
      name: "failing",
      priority: 1,
      fetchConfig: { kind: "api", baseUrl: "https://fail.test", auth: { kind: "none" } },
      async fetch() { throw new Error("network error"); },
      parse() { return []; },
      normalize() { return []; },
    };
    registry.register(failingAdapter);

    await expect(registry.processSource(failingAdapter)).rejects.toThrow("network error");
  });
});
