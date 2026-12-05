import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { busyMessage, checkQuota, dailyTokensLeft, noteFirecrawl, noteGroq, persistQuota, resetLiveQuota, runModels } from "@/lib/agent/quota";
import { memoryStore, openStore, type RunTrace } from "@/lib/agent/store";
import { slotter } from "@/lib/agent/tools";
import { resultHeadline } from "@/lib/ui/result";
import github from "@/data/guides/github.json";
import type { Guide } from "@/lib/schema";

const BIG = "openai/gpt-oss-120b";
const SMALL = "openai/gpt-oss-20b";
const NOW = 1_800_000_000_000;
const MIN = 60_000;
const h = (o: Record<string, string>) => new Headers(o);
const run = (at: number, model: string, tokens: number): RunTrace => ({
  id: String(at), query: "x", query_key: "x", app_key: "x", status: "done", slug: "x", steps: [], urls: [], tool_calls: [],
  tokens: { input: tokens, output: 0, cache_read: 0, by_model: { [model]: { input: tokens - 1000, output: 1000, calls: 5 } } }, ms: 1, model, created_at: at,
});

beforeEach(() => resetLiveQuota());

describe("pre-run quota check", () => {
  it("fresh quota: the run can start", async () => {
    noteGroq(BIG, h({ "x-ratelimit-remaining-tokens": "7900", "x-ratelimit-remaining-requests": "990", "x-ratelimit-reset-requests": "2m" }), 200, undefined, NOW);
    expect(await checkQuota(memoryStore(), { models: [BIG, SMALL], now: NOW, credits: async () => 900 })).toBeNull();
  });

  it("a 429 with a long retry-after (daily limit, as Calendly hit: 1249 s) makes the next run 'busy', ~21 min", async () => {
    noteGroq(BIG, h({ "retry-after": "1249" }), 429, 1_249_000, NOW);
    const b = await checkQuota(memoryStore(), { models: [BIG], now: NOW + MIN });
    expect(b).toMatchObject({ busy: true, message: "Free-tier quota reached. Try again in ~20 min", retry_in_ms: 1_249_000 - MIN });
    expect(b!.reasons[0]).toMatch(/retry-after 1249 s/);
  });

  it("a short 429 (per-minute pacing) is not 'busy'", async () => {
    noteGroq(BIG, h({ "retry-after": "20" }), 429, 20_000, NOW);
    expect(await checkQuota(memoryStore(), { models: [BIG], now: NOW })).toBeNull();
  });

  it("requests-per-day nearly used up: busy until the header's reset", async () => {
    noteGroq(SMALL, h({ "x-ratelimit-remaining-requests": "3", "x-ratelimit-reset-requests": "45m0s" }), 200, undefined, NOW);
    expect(await checkQuota(memoryStore(), { models: [SMALL], now: NOW })).toMatchObject({ retry_in_ms: 45 * MIN, message: busyMessage(45 * MIN) });
  });

  it("daily tokens: a bucket refilling at TPD/24 h, replayed from our runs (Groq sends no TPD header)", async () => {
    const store = memoryStore();
    const DAY = 24 * 60 * MIN;
    await store.saveRun(run(NOW - DAY - MIN, BIG, 150_000)); // older than 24 h: ignored
    for (let i = 0; i < 13; i++) await store.saveRun(run(NOW - 13 * MIN + i * MIN, BIG, 15_000)); // 195K in the last 13 min
    const b = await checkQuota(store, { models: [BIG], now: NOW });
    expect(b?.reasons[0]).toMatch(/daily tokens left, a run needs ~18K .*195K used in 24 h/);
    // ~6.8K left (5K + 13 min of refill at ~139/min); 18K needed -> ~81 min of refill
    expect(b!.retry_in_ms! / MIN).toBeGreaterThan(75);
    expect(b!.retry_in_ms! / MIN).toBeLessThan(90);
    // the same usage 20 h ago has refilled: not busy
    const old = memoryStore();
    for (let i = 0; i < 13; i++) await old.saveRun(run(NOW - 20 * 60 * MIN + i * MIN, BIG, 15_000));
    expect(await checkQuota(old, { models: [BIG], now: NOW })).toBeNull();
    expect(await checkQuota(store, { models: [SMALL], now: NOW })).toBeNull();
  });

  it("dailyTokensLeft: full with no usage, capped at TPD, linear refill", () => {
    const DAY = 24 * 60 * MIN;
    expect(dailyTokensLeft([], 200_000, NOW)).toBe(200_000);
    expect(dailyTokensLeft([{ at: NOW - DAY / 2, t: 200_000 }], 200_000, NOW)).toBeCloseTo(100_000, 0);
    expect(dailyTokensLeft([{ at: NOW - DAY / 2, t: 10_000 }], 200_000, NOW)).toBe(200_000);
  });

  it("Firecrawl: a 429 blocks for its retry-after; too few credits is busy with no ETA", async () => {
    noteFirecrawl(429, 40_000, NOW);
    expect(await checkQuota(memoryStore(), { models: [], now: NOW })).toMatchObject({ retry_in_ms: 40_000, message: "Free-tier quota reached. Try again in ~1 min" });
    resetLiveQuota();
    expect(await checkQuota(memoryStore(), { models: [], now: NOW, credits: async () => 5 })).toMatchObject({ retry_in_ms: null, message: "Free-tier quota reached. Try again later" });
    expect(await checkQuota(memoryStore(), { models: [], now: NOW, credits: async () => { throw new Error("down"); } })).toBeNull();
  });

  it("snapshots persist in the store, so the CLI and the web server share them", async () => {
    const store = memoryStore();
    noteGroq(BIG, h({}), 429, 1_249_000, NOW);
    await persistQuota(store);
    resetLiveQuota(); // a new process
    expect(await checkQuota(store, { models: [BIG], now: NOW })).not.toBeNull();
  });

  it("extraction with a fallback: busy only when both models are; free when the first of them is", async () => {
    const models = runModels({ resolve: { model: SMALL }, extract: { model: BIG }, extractFallback: { model: SMALL } });
    expect(models).toEqual([SMALL, [BIG, SMALL]]);
    noteGroq(BIG, h({}), 429, 1_249_000, NOW);
    expect(await checkQuota(memoryStore(), { models: [[BIG, SMALL]], now: NOW })).toBeNull();
    noteGroq(SMALL, h({}), 429, 600_000, NOW);
    expect(await checkQuota(memoryStore(), { models: [[BIG, SMALL]], now: NOW })).toMatchObject({ retry_in_ms: 600_000 });
    expect(runModels({ resolve: { model: SMALL }, extract: { model: BIG } })).toEqual([SMALL, BIG]);
  });

  it("busy headline on the run screen", () => {
    expect(resultHeadline({ busy: true, message: "Free-tier quota reached. Try again in ~20 min", retry_in_s: 1200, guides: [] })).toBe("Free-tier quota reached. Try again in ~20 min");
  });
});

describe("Firecrawl spacing", () => {
  it("one call per interval per endpoint; endpoints are independent", async () => {
    let t = 0;
    const waits: number[] = [];
    const slot = slotter(6_500, () => t, async (ms) => { waits.push(ms); });
    expect(await Promise.all([slot("search"), slot("search"), slot("search"), slot("scrape")])).toEqual([0, 6_500, 13_000, 0]);
    t = 20_000;
    expect(await slot("search")).toBe(0); // the window has passed
    expect(waits).toEqual([6_500, 13_000]);
  });
});

describe("persistent, versioned guides", () => {
  const guide = github as unknown as Guide;
  for (const [name, make] of [
    ["memory", async () => memoryStore()],
    ["SQLite", async () => openStore(`file:${join(mkdtempSync(join(tmpdir(), "oauth-runway-")), "t.db").replaceAll("\\", "/")}`)],
  ] as const) {
    it(`${name}: each save is a new version; latest by default; nothing expires`, async () => {
      const store = await make();
      await store.saveGuide({ slug: "acme", app_key: "acme", guide: { ...guide, app_name: "Acme v1" }, created_at: 1_000 });
      await store.saveGuide({ slug: "acme", app_key: "acme", guide: { ...guide, app_name: "Acme v2" }, created_at: 2_000 });
      expect((await store.getGuide("acme"))).toMatchObject({ version: 2, guide: { app_name: "Acme v2" } });
      expect((await store.getGuide("acme", 1))?.guide.app_name).toBe("Acme v1");
      expect(await store.getGuide("acme", 3)).toBeNull();
      expect(await store.listVersions("acme")).toEqual([{ version: 2, created_at: 2_000 }, { version: 1, created_at: 1_000 }]);
      expect((await store.listGuides(10)).map((g) => g.guide.app_name)).toEqual(["Acme v2"]);
      await store.setKv("k", { a: 1 });
      expect(await store.getKv("k")).toEqual({ a: 1 });
    });
  }
});
