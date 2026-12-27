import type { UsageEvent, UsageState } from "@precious-tokens/core";
import type { Theme, ThemeContext } from "@precious-tokens/core/theme";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FRAME_MS, STORAGE_KEY, ThemeEngine } from "./engine.ts";
import { mountPicker } from "./picker.ts";
import { renderTextLayer } from "./text-layer.ts";

const now = 1_798_357_000_000;

const state: UsageState = {
  generatedAt: now,
  providers: [
    {
      id: "claude-code",
      displayName: "Claude Code",
      capabilities: [],
      limits: [
        { kind: "5h", usedPct: 84, resetsAt: now + 3_600_000, stale: false },
      ],
      limitsUpdatedAt: now,
      sessions: [
        {
          id: "s",
          label: "demo",
          model: null,
          contextUsedPct: 40,
          contextTokens: 1,
          contextWindowSize: 1,
          costUsd: null,
          updatedAt: now,
        },
      ],
      tokensToday: null,
      burnRatePerHour: null,
    },
  ],
};

function fakeTheme(id: string, showsAllNumbers = false) {
  const calls: string[] = [];
  let ctx: ThemeContext | null = null;
  const theme: Theme = {
    manifest: {
      id,
      name: id.toUpperCase(),
      description: `The ${id} theme.`,
      metrics: ["context"],
      reducedMotion: "supported",
      preferredSize: { width: 1, height: 1 },
      showsAllNumbers,
    },
    mount(el, c) {
      ctx = c;
      calls.push(`mount:${String(c.reducedMotion)}`);
      el.textContent = id;
    },
    update(view, prev) {
      calls.push(
        `update:${String(view.focus?.contextUsedPct)}:${prev ? "prev" : "first"}`,
      );
    },
    onEvent(event) {
      calls.push(`event:${event.type}`);
    },
    unmount() {
      calls.push("unmount");
    },
  };
  return { theme, calls, ctx: () => ctx };
}

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => {
      data[k] = v;
    },
  };
}

function fakeQuery(matches: boolean) {
  const target = new EventTarget() as MediaQueryList & { matches: boolean };
  Object.defineProperty(target, "matches", { value: matches, writable: true });
  return target;
}

let frames: FrameRequestCallback[];
const raf = (cb: FrameRequestCallback) => frames.push(cb);
function runFrame(time: number) {
  const pending = frames;
  frames = [];
  for (const cb of pending) cb(time);
}

function setup(
  options: {
    storage?: ReturnType<typeof memoryStorage>;
    reduced?: boolean;
  } = {},
) {
  const stage = document.createElement("div");
  const textLayer = document.createElement("section");
  const announced: UsageEvent[] = [];
  const a = fakeTheme("alpha");
  const b = fakeTheme("beta", true);
  const query = fakeQuery(options.reduced ?? false);
  const engine = new ThemeEngine({
    stage,
    textLayer,
    announcer: { announce: (e) => announced.push(e) },
    themes: [a.theme, b.theme],
    storage: options.storage ?? memoryStorage(),
    reducedMotionQuery: query,
    now: () => now,
    raf,
  });
  return { engine, stage, textLayer, announced, a, b, query };
}

beforeEach(() => {
  frames = [];
});

describe("ThemeEngine", () => {
  it("shows the first theme, or the one saved last time", () => {
    const first = setup();
    first.engine.start();
    expect(first.engine.current?.manifest.id).toBe("alpha");
    expect(first.stage.dataset.theme).toBe("alpha");

    const saved = setup({ storage: memoryStorage({ [STORAGE_KEY]: "beta" }) });
    saved.engine.start();
    expect(saved.engine.current?.manifest.id).toBe("beta");

    const unknown = setup({
      storage: memoryStorage({ [STORAGE_KEY]: "gone" }),
    });
    unknown.engine.start();
    expect(unknown.engine.current?.manifest.id).toBe("alpha");
  });

  it("switches theme, remembers it, and gives the new one the current view", () => {
    const storage = memoryStorage();
    const { engine, stage, a, b } = setup({ storage });
    engine.start();
    engine.setState(state);
    engine.select("beta");
    expect(a.calls).toEqual(["mount:false", "update:40:first", "unmount"]);
    expect(b.calls).toEqual(["mount:false", "update:40:first"]);
    expect(stage.textContent).toBe("beta");
    expect(storage.data[STORAGE_KEY]).toBe("beta");
    engine.select("nope");
    engine.select("beta");
    expect(b.calls).toHaveLength(2);
  });

  it("passes the previous view on later updates", () => {
    const { engine, a } = setup();
    engine.start();
    engine.setState(state);
    engine.redraw();
    expect(a.calls.at(-1)).toBe("update:40:prev");
  });

  it("writes every number in the text layer, unless the theme already does", () => {
    const { engine, textLayer } = setup();
    engine.start();
    engine.setState(state);
    expect(textLayer.hidden).toBe(false);
    expect(
      [...textLayer.querySelectorAll("li")].map((li) => li.textContent),
    ).toEqual(["Context (demo) 40%", "5-hour limit 84%, High, resets in 1h"]);
    engine.select("beta");
    expect(textLayer.hidden).toBe(true);
  });

  it("sends events to the announcer and the theme", () => {
    const { engine, announced, a } = setup();
    engine.start();
    const event: UsageEvent = {
      type: "compacted",
      provider: "p",
      sessionId: "s",
      at: 0,
    };
    engine.onEvent(event);
    expect(announced).toEqual([event]);
    expect(a.calls.at(-1)).toBe("event:compacted");
  });

  it("runs frames at up to 30 fps, only while asked to", () => {
    const { engine, a } = setup();
    engine.start();
    const ctx = a.ctx();
    const times: number[] = [];
    const tick = (t: number) => {
      times.push(t);
      if (times.length < 3) ctx?.requestFrame(tick);
    };
    ctx?.requestFrame(tick);
    runFrame(1_000);
    runFrame(1_000 + FRAME_MS / 2); // too soon: skipped, still queued
    runFrame(1_000 + FRAME_MS);
    runFrame(1_000 + 2 * FRAME_MS);
    expect(times).toEqual([1_000, 1_000 + FRAME_MS, 1_000 + 2 * FRAME_MS]);
    expect(frames).toHaveLength(0);
  });

  it("stops frames while the page is hidden and resumes after", () => {
    const { engine, a } = setup();
    engine.start();
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    const seen: number[] = [];
    a.ctx()?.requestFrame((t) => seen.push(t));
    expect(frames).toHaveLength(0);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    runFrame(5_000);
    expect(seen).toEqual([5_000]);
    hidden.mockRestore();
  });

  it("drops a theme's pending frames when it is unmounted", () => {
    const { engine, a } = setup();
    engine.start();
    const seen: number[] = [];
    a.ctx()?.requestFrame((t) => seen.push(t));
    engine.select("beta");
    runFrame(1_000);
    expect(seen).toEqual([]);
  });

  it("mounts again when reduced motion is switched", () => {
    const { engine, a, query } = setup({ reduced: false });
    engine.start();
    query.matches = true;
    query.dispatchEvent(new Event("change"));
    expect(a.calls).toEqual(["mount:false", "unmount", "mount:true"]);
    expect(a.ctx()?.reducedMotion).toBe(true);
  });

  it("keeps switching theme when storage refuses", () => {
    const refusing = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    const { engine } = setup({ storage: refusing as never });
    engine.start();
    expect(engine.current?.manifest.id).toBe("alpha");
    engine.select("beta");
    expect(engine.current?.manifest.id).toBe("beta");
  });

  it("keeps running frames when one callback throws", () => {
    const { engine, a } = setup();
    engine.start();
    const errors = vi
      .spyOn(globalThis, "reportError")
      .mockImplementation(() => undefined);
    const seen: number[] = [];
    a.ctx()?.requestFrame(() => {
      throw new Error("theme bug");
    });
    a.ctx()?.requestFrame((t) => {
      seen.push(t);
      a.ctx()?.requestFrame((t2) => seen.push(t2));
    });
    runFrame(1_000);
    runFrame(1_000 + FRAME_MS);
    expect(seen).toEqual([1_000, 1_000 + FRAME_MS]);
    expect(errors).toHaveBeenCalledTimes(1);
    errors.mockRestore();
  });

  it("ignores frames asked for by a theme after it was unmounted", () => {
    const { engine, a } = setup();
    engine.start();
    const old = a.ctx();
    engine.select("beta");
    const seen: number[] = [];
    old?.requestFrame((t) => seen.push(t));
    runFrame(1_000);
    expect(seen).toEqual([]);
    expect(frames).toHaveLength(0);
  });

  it("exposes the view the theme drew", () => {
    const { engine } = setup();
    engine.start();
    expect(engine.view).toBeNull();
    engine.setState(state);
    expect(engine.view?.focus?.id).toBe("s");
  });

  it("needs at least one theme", () => {
    expect(
      () =>
        new ThemeEngine({
          stage: document.createElement("div"),
          textLayer: document.createElement("div"),
          announcer: { announce: () => undefined },
          themes: [],
        }),
    ).toThrow(/No themes/);
  });
});

describe("text layer", () => {
  it("says when there is no session", () => {
    const el = document.createElement("section");
    renderTextLayer(el, stateless());
    expect([...el.querySelectorAll("li")].map((li) => li.textContent)).toEqual([
      "No Claude Code session yet",
    ]);
  });

  function stateless() {
    return {
      now,
      provider: null,
      focus: null,
      focusIdle: false,
      limits: {},
      tokensToday: null,
      burnRatePerHour: null,
    };
  }
});

describe("mountPicker", () => {
  it("lists the themes, shows the current one and switches on change", () => {
    const { engine } = setup();
    engine.start();
    const select = document.createElement("select");
    const description = document.createElement("p");
    description.id = "desc";
    mountPicker(select, engine, description);
    expect(select.getAttribute("aria-describedby")).toBe("desc");
    expect(description.textContent).toBe("The alpha theme.");
    expect([...select.options].map((o) => [o.value, o.textContent])).toEqual([
      ["alpha", "ALPHA"],
      ["beta", "BETA"],
    ]);
    expect(select.value).toBe("alpha");
    select.value = "beta";
    select.dispatchEvent(new Event("change"));
    expect(engine.current?.manifest.id).toBe("beta");
    expect(description.textContent).toBe("The beta theme.");
  });
});

describe("history for themes", () => {
  it("passes requests through, and answers null when it can't", async () => {
    const a = fakeTheme("alpha");
    const b = fakeTheme("beta");
    const reply = {
      provider: "p",
      range: "7d" as const,
      step: "day" as const,
      points: [],
      models: [],
    };
    let fail = false;
    const engine = new ThemeEngine({
      stage: document.createElement("div"),
      textLayer: document.createElement("section"),
      announcer: { announce: () => {} },
      themes: [a.theme, b.theme],
      storage: memoryStorage(),
      raf,
      history: async () => {
        if (fail) throw new Error("offline");
        return reply;
      },
    });
    engine.start();
    const ctx = a.ctx();
    expect(await ctx?.history("7d")).toBe(reply);
    fail = true;
    expect(await ctx?.history("7d")).toBeNull();
    fail = false;
    // A theme that was switched away from gets nothing more.
    engine.select("beta");
    expect(await ctx?.history("7d")).toBeNull();
    expect(await b.ctx()?.history("7d")).toBe(reply);
  });

  it("drops a reply that lands after the theme was switched away from", async () => {
    const a = fakeTheme("alpha");
    const b = fakeTheme("beta");
    let answer: (
      h: null | {
        provider: string;
        range: "24h";
        step: "hour";
        points: [];
        models: [];
      },
    ) => void = () => {};
    const engine = new ThemeEngine({
      stage: document.createElement("div"),
      textLayer: document.createElement("section"),
      announcer: { announce: () => {} },
      themes: [a.theme, b.theme],
      storage: memoryStorage(),
      raf,
      history: () => new Promise((resolve) => (answer = resolve)),
    });
    engine.start();
    const pending = a.ctx()?.history("24h");
    engine.select("beta");
    answer({
      provider: "p",
      range: "24h",
      step: "hour",
      points: [],
      models: [],
    });
    expect(await pending).toBeNull();
  });

  it("answers null when the page has no history source", async () => {
    const { engine, a } = setup();
    engine.start();
    expect(await a.ctx()?.history("24h")).toBeNull();
  });
});
