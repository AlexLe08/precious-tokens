import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connect, type ConnectionStatus } from "./connection.ts";

class FakeEventSource extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static instances: FakeEventSource[] = [];
  readyState = 0;
  closed = false;
  url: string;
  constructor(url: string) {
    super();
    this.url = url;
    FakeEventSource.instances.push(this);
  }
  close() {
    this.closed = true;
  }
  send(type: string, data: unknown) {
    this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data) }));
  }
}

describe("connect", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeEventSource.instances = [];
  });
  afterEach(() => vi.useRealTimers());

  function start() {
    const statuses: ConnectionStatus[] = [];
    const states: unknown[] = [];
    const events: unknown[] = [];
    const stop = connect(
      "/api/events",
      {
        onState: (s) => states.push(s),
        onEvent: (e) => events.push(e),
        onStatus: (s) => statuses.push(s),
      },
      FakeEventSource as unknown as typeof EventSource,
    );
    return { statuses, states, events, stop };
  }

  it("passes on state and events, and reports the link", () => {
    const { statuses, states, events } = start();
    const es = FakeEventSource.instances[0];
    es?.dispatchEvent(new Event("open"));
    es?.send("state", { generatedAt: 1, providers: [] });
    es?.send("usage-event", { type: "compacted" });
    expect(es?.url).toBe("/api/events");
    expect(statuses).toEqual(["connecting", "live"]);
    expect(states).toEqual([{ generatedAt: 1, providers: [] }]);
    expect(events).toEqual([{ type: "compacted" }]);
  });

  it("waits while EventSource retries, and retries itself once it gives up", () => {
    const { statuses, stop } = start();
    const first = FakeEventSource.instances[0];
    first?.dispatchEvent(new Event("error"));
    expect(statuses.at(-1)).toBe("offline");
    expect(FakeEventSource.instances).toHaveLength(1);
    if (first) first.readyState = FakeEventSource.CLOSED;
    first?.dispatchEvent(new Event("error"));
    expect(statuses.at(-1)).toBe("offline");
    vi.advanceTimersByTime(5_000);
    expect(FakeEventSource.instances).toHaveLength(2);
    stop();
    expect(FakeEventSource.instances[1]?.closed).toBe(true);
  });
});
