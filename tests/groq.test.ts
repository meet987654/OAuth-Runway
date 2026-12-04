import { describe, expect, it } from "vitest";
import { z } from "zod";
import { DraftSchema, ResolveSchema, SECTIONS } from "@/lib/agent/draft";
import { GroqError, groqLlm, retryAfterMs, strictJsonSchema, toChatMessages, TpmPacer } from "@/lib/agent/groq";
import { ModelOutputError, ModelRateLimitError } from "@/lib/agent/llm";

const FAKE_KEY = ["gsk", "fake", "key"].join("_"); // built at runtime so a repo secret scan stays clean

function mockFetch(responses: { status?: number; body: unknown; headers?: Record<string, string> }[]) {
  const requests: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    requests.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    const r = responses.shift();
    if (!r) throw new Error("unexpected extra request");
    return new Response(typeof r.body === "string" ? r.body : JSON.stringify(r.body), { status: r.status ?? 200, headers: r.headers });
  }) as unknown as typeof fetch;
  return { f, requests };
}

const chat = (content: string, finish = "stop") => ({
  id: "c1", model: "openai/gpt-oss-120b",
  choices: [{ finish_reason: finish, message: { content } }],
  usage: { prompt_tokens: 1200, completion_tokens: 80, prompt_tokens_details: { cached_tokens: 200 } },
});

const RESOLVED = { is_real_app: false, reason: "unknown", app_name: "Flurbix Cloud", homepage: null, developer_docs_url: null, developer_console_url: null, official_domains: [], oauth_hosts: [], composio_slug_guesses: [] };
const params = (over: object = {}) => ({ system: "s", messages: [{ role: "user" as const, content: "q" }], schema: ResolveSchema, effort: "low" as const, maxTokens: 500, timeoutMs: 5000, ...over });

/** Fake clock: sleep advances it. */
function clock(start = 0) {
  let t = start;
  const waits: number[] = [];
  return { now: () => t, sleep: async (ms: number) => { waits.push(ms); t += ms; }, waits };
}

describe("Groq adapter", () => {
  it("defaults to openai/gpt-oss-120b", () => {
    expect(groqLlm(undefined, FAKE_KEY).model).toBe("openai/gpt-oss-120b");
  });

  it("parse() sends a strict json_schema, translates usage and validates the reply with Zod", async () => {
    const { f, requests } = mockFetch([{ body: chat(JSON.stringify(RESOLVED)) }]);
    const r = await groqLlm("openai/gpt-oss-20b", FAKE_KEY, f, { pacer: new TpmPacer() }).parse(params());
    expect(r.parsed).toEqual(RESOLVED);
    expect(r.message.usage).toMatchObject({ input_tokens: 1000, cache_read_input_tokens: 200, output_tokens: 80 });
    const body = requests[0]!.body;
    expect(body.model).toBe("openai/gpt-oss-20b");
    expect(body.reasoning_effort).toBe("low");
    const rf = body.response_format as { type: string; json_schema: { strict: boolean } };
    expect(rf).toMatchObject({ type: "json_schema", json_schema: { strict: true } });
    expect(body.tools).toBeUndefined();
  });

  it("schema mismatch -> ModelOutputError (the pipeline retries once with a shorter prompt)", async () => {
    const { f } = mockFetch([{ body: chat('{"is_real_app":"maybe"}') }]);
    await expect(groqLlm("openai/gpt-oss-120b", FAKE_KEY, f, { pacer: new TpmPacer() }).parse(params())).rejects.toBeInstanceOf(ModelOutputError);
  });

  it("400 output_parse_failed -> ModelOutputError, not a generic error", async () => {
    const { f } = mockFetch([{ status: 400, body: { error: { message: "Failed to parse output", code: "output_parse_failed" } } }]);
    const err = await groqLlm("openai/gpt-oss-120b", FAKE_KEY, f, { pacer: new TpmPacer() }).parse(params()).catch((e: Error) => e);
    expect(err).toBeInstanceOf(ModelOutputError);
    expect((err as Error).message).toMatch(/output_parse_failed/);
  });

  it("other HTTP errors surface raw (GroqError) and never include the key", async () => {
    const { f } = mockFetch([{ status: 500, body: { error: { message: "internal" } } }]);
    const err = await groqLlm("openai/gpt-oss-120b", FAKE_KEY, f, { pacer: new TpmPacer() }).parse(params()).catch((e: Error) => e);
    expect(err).toBeInstanceOf(GroqError);
    expect((err as Error).message).toMatch(/Groq HTTP 500: .*internal/);
    expect((err as Error).message).not.toContain(FAKE_KEY);
  });

  it("strict schema: every object requires all its properties and forbids extras (draft and every section)", () => {
    for (const s of [DraftSchema, ResolveSchema, ...Object.values(SECTIONS)]) {
      const js = strictJsonSchema(s as z.ZodType);
      const bad: string[] = [];
      const walk = (n: unknown, path: string): void => {
        if (Array.isArray(n)) return n.forEach((x, i) => walk(x, `${path}[${i}]`));
        if (!n || typeof n !== "object") return;
        const o = n as Record<string, unknown>;
        if (o.type === "object" && o.properties) {
          const keys = Object.keys(o.properties as object).sort();
          if (o.additionalProperties !== false || JSON.stringify([...(o.required as string[])].sort()) !== JSON.stringify(keys)) bad.push(path);
        }
        for (const [k, v] of Object.entries(o)) walk(v, `${path}.${k}`);
      };
      walk(js, "$");
      expect(bad).toEqual([]);
      expect(js.$schema).toBeUndefined();
    }
  });

  it("sends text only, system first", () => {
    expect(toChatMessages("s", [{ role: "user", content: [{ type: "text", text: "a" }, { type: "text", text: "b" }] }])).toEqual([
      { role: "system", content: "s" }, { role: "user", content: "a\nb" },
    ]);
  });
});

describe("TPM pacing", () => {
  it("TpmPacer: no wait under the limit; waits until the oldest call leaves the 60 s window", () => {
    let t = 0;
    const p = new TpmPacer(8_000, () => t);
    expect(p.waitFor(3_000)).toBe(0);
    p.record(4_000);
    t = 10_000;
    p.record(3_000);
    t = 20_000;
    expect(p.used()).toBe(7_000);
    // 7,000 + 2,000 > 7,600 (95%): wait until the first entry (t=0) expires at 60 s
    expect(p.waitFor(2_000)).toBe(40_000 + 250);
    t = 61_000;
    expect(p.used()).toBe(3_000);
    expect(p.waitFor(2_000)).toBe(0);
  });

  it("waits before sending when the model's last-minute tokens are too high, and reports the wait", async () => {
    const c = clock(100_000);
    const pacer = new TpmPacer(8_000, c.now);
    pacer.record(7_500, 90_000);
    const { f, requests } = mockFetch([{ body: chat(JSON.stringify(RESOLVED)) }]);
    const waits: string[] = [];
    await groqLlm("openai/gpt-oss-20b", FAKE_KEY, f, { pacer, sleep: c.sleep, now: c.now }).parse(params({ onWait: (_ms: number, why: string) => waits.push(why) }));
    expect(c.waits).toEqual([50_250]); // until the 90 s entry leaves the window at 150 s
    expect(waits[0]).toMatch(/TPM pacing/);
    expect(requests).toHaveLength(1);
  });

  it("never waits past the run deadline: throws ModelRateLimitError without sending", async () => {
    const c = clock(100_000);
    const pacer = new TpmPacer(8_000, c.now);
    pacer.record(7_500, 90_000);
    const { f, requests } = mockFetch([]);
    const err = await groqLlm("openai/gpt-oss-20b", FAKE_KEY, f, { pacer, sleep: c.sleep, now: c.now }).parse(params({ deadline: 120_000 })).catch((e: Error) => e);
    expect(err).toBeInstanceOf(ModelRateLimitError);
    expect(requests).toHaveLength(0);
    expect(c.waits).toEqual([]);
  });

  it("separate pacers per model: a full 120b window doesn't slow the 20b model", async () => {
    const c = clock(0);
    const big = new TpmPacer(8_000, c.now);
    big.record(8_000);
    const { f } = mockFetch([{ body: chat(JSON.stringify(RESOLVED)) }]);
    await groqLlm("openai/gpt-oss-20b", FAKE_KEY, f, { pacer: new TpmPacer(8_000, c.now), sleep: c.sleep, now: c.now }).parse(params());
    expect(c.waits).toEqual([]);
  });
});

describe("429 handling", () => {
  const limited = { status: 429, headers: { "retry-after": "7" }, body: { error: { message: "Rate limit reached for model `openai/gpt-oss-120b` in organization `org_0fake0test0id00000000000` on tokens per minute (TPM): Limit 8000. Please try again in 6.5s." } } };

  it("waits for retry-after once, then resends", async () => {
    const c = clock();
    const { f, requests } = mockFetch([limited, { body: chat(JSON.stringify(RESOLVED)) }]);
    const r = await groqLlm("openai/gpt-oss-120b", FAKE_KEY, f, { pacer: new TpmPacer(8_000, c.now), sleep: c.sleep, now: c.now }).parse(params());
    expect(r.parsed).toEqual(RESOLVED);
    expect(c.waits).toEqual([7_000]);
    expect(requests).toHaveLength(2);
  });

  it("a second 429 -> ModelRateLimitError (\"model rate limit\"), never a loop, org id redacted", async () => {
    const c = clock();
    const { f, requests } = mockFetch([limited, limited]);
    const err = (await groqLlm("openai/gpt-oss-120b", FAKE_KEY, f, { pacer: new TpmPacer(8_000, c.now), sleep: c.sleep, now: c.now }).parse(params()).catch((e: Error) => e)) as Error;
    expect(err).toBeInstanceOf(ModelRateLimitError);
    expect(err.message).toMatch(/^model rate limit/);
    expect(err.message).toContain("org_[redacted]");
    expect(err.message).not.toContain("org_0fake");
    expect(requests).toHaveLength(2);
  });

  it("a retry-after past the run deadline -> ModelRateLimitError without waiting", async () => {
    const c = clock();
    const { f, requests } = mockFetch([limited]);
    const err = await groqLlm("openai/gpt-oss-120b", FAKE_KEY, f, { pacer: new TpmPacer(8_000, c.now), sleep: c.sleep, now: c.now }).parse(params({ deadline: 3_000 })).catch((e: Error) => e);
    expect(err).toBeInstanceOf(ModelRateLimitError);
    expect(c.waits).toEqual([]);
    expect(requests).toHaveLength(1);
  });

  it("retryAfterMs: header, then Groq's 'try again in' text, then 20 s", () => {
    expect(retryAfterMs(new Headers({ "retry-after": "3" }), "")).toBe(3_000);
    expect(retryAfterMs(new Headers(), "Please try again in 21.285s.")).toBeCloseTo(21_285);
    expect(retryAfterMs(new Headers(), "Please try again in 1m2.5s.")).toBeCloseTo(62_500);
    expect(retryAfterMs(new Headers(), "nope")).toBe(20_000);
  });
});

describe("redactIds (bug 2)", () => {
  it("redacts org, account, project, user and team ids but leaves ordinary words", async () => {
    const { redactIds } = await import("@/lib/agent/redact");
    expect(redactIds("organization `org_0fake0test0id00000000000` service tier")).toBe("organization `org_[redacted]` service tier");
    expect(redactIds("acct_1A2b3C4d5E proj_abcdef12 user-9x8y7z6w team_QWERTY12")).toBe("acct_[redacted] proj_[redacted] user-[redacted] team_[redacted]");
    expect(redactIds("user_agent org_chart rate limit 8000")).toBe("user_agent org_chart rate limit 8000");
  });

  it("a Groq HTTP error carries no org id", async () => {
    const { f } = mockFetch([{ status: 503, body: { error: { message: "Service unavailable for organization `org_0fake0test0id00000000000`" } } }]);
    const err = (await groqLlm("openai/gpt-oss-120b", FAKE_KEY, f, { pacer: new TpmPacer() }).parse(params()).catch((e: Error) => e)) as Error;
    expect(err.message).toContain("org_[redacted]");
    expect(err.message).not.toContain("org_0fake");
  });
});
