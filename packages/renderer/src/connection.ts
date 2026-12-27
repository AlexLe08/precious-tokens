// The live link to the collector: Server-Sent Events from /api/events,
// which carry the full state on connect and on every change, plus the
// usage events. EventSource reconnects by itself while the collector
// restarts; once it gives up, this tries again on a slower timer.

import type { UsageEvent, UsageState } from "@precious-tokens/core";

export type ConnectionStatus = "connecting" | "live" | "offline";

export interface ConnectionHandlers {
  onState(state: UsageState): void;
  onEvent(event: UsageEvent): void;
  onStatus(status: ConnectionStatus): void;
}

const RETRY_MS = 5_000;

export function connect(
  url: string,
  handlers: ConnectionHandlers,
  EventSourceImpl: typeof EventSource = EventSource,
): () => void {
  let source: EventSource | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const open = () => {
    handlers.onStatus("connecting");
    const es = new EventSourceImpl(url);
    source = es;
    es.addEventListener("open", () => handlers.onStatus("live"));
    es.addEventListener("state", (e) => {
      handlers.onState(
        JSON.parse((e as MessageEvent<string>).data) as UsageState,
      );
    });
    es.addEventListener("usage-event", (e) => {
      handlers.onEvent(
        JSON.parse((e as MessageEvent<string>).data) as UsageEvent,
      );
    });
    es.addEventListener("error", () => {
      // While the collector is down, browsers keep retrying in the
      // CONNECTING state rather than closing, so either way the page is
      // offline until "open" fires again.
      handlers.onStatus("offline");
      if (es.readyState === EventSourceImpl.CLOSED && !stopped) {
        retry = setTimeout(open, RETRY_MS);
      }
    });
  };
  open();

  return () => {
    stopped = true;
    if (retry) clearTimeout(retry);
    source?.close();
  };
}
