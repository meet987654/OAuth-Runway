import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ResolveSchema, SECTIONS } from "@/lib/agent/draft";
import { GroqError, groqLlm, parseDuration, retryAfterMs, strictJsonSchema, toChatMessages, TokenBucket } from "@/lib/agent/groq";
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
  usage: { prompt_tokens: 1200, completion_tokens: 80, prompt_tokens_details: { cached_tokens: 200 }, queue_time: 0.0123, total_time: 0.4567 },
});

const RESOLVED = { is_real_app: false, reason: "unknown", app_name: "Flurbix Cloud", homepage: null, developer_docs_url: null, developer_console_url: null, docs_hosts: [], review_hosts: [], official_domains: [], oauth_hosts: [], composio_slug_guesses: [] };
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
    const r = await groqLlm("openai/gpt-oss-20b", FAKE_KEY, f, { bucket: new TokenBucket() }).parse(params());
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
    await expect(groqLlm("openai/gpt-oss-120b", FAKE_KEY, f, { bucket: new TokenBucket() }).parse(params())).rejects.toBeInstanceOf(ModelOutputError);
  });

  it("400 output_parse_failed -> ModelOutputError, not a generic error", async () => {
    const { f } = mockFetch([{ status: 400, body: { error: { message: "Failed to parse output", code: "output_parse_failed" } } }]);
    const err = await groqLlm("openai/gpt-oss-120b", FAKE_KEY, f, { bucket: new TokenBucket() }).parse(params()).catch((e: Error) => e);
    expect(err).toBeInstanceOf(ModelOutputError);
    expect((err as Error).message).toMatch(/output_parse_failed/);
  });

  it("other HTTP errors surface raw (GroqError) and never include the key", async () => {
    const { f } = mockFetch([{ status: 500, body: { error: { message: "internal" } } }]);
    const err = await groqLlm("openai/gpt-oss-120b", FAKE_KEY, f, { bucket: new TokenBucket() }).parse(params()).catch((e: Error) => e);
    expect(err).toBeInstanceOf(GroqError);
    expect((err as Error).message).toMatch(/Groq HTTP 500: .*internal/);
    expect((err as Error).message).not.toContain(FAKE_KEY);
  });

  it("every extraction schema is strict-compatible: all properties required, additionalProperties false at every level, nullable as type [X, null]", () => {
    const problems: string[] = [];
    const walk = (n: unknown, path: string, sent: boolean): void => {
      if (Array.isArray(n)) return n.forEach((x, i) => walk(x, `${path}[${i}]`, sent));
      if (!n || typeof n !== "object") return;
      const o = n as Record<string, unknown>;
      if (o.type === "object" || o.properties) {
        const keys = Object.keys((o.properties as object) ?? {});
        const req = (o.required as string[] | undefined) ?? [];
        for (const k of keys) if (!req.includes(k)) problems.push(`${path}.${k} not in required`);
        if (o.additionalProperties !== false) problems.push(`${path} lacks additionalProperties: false`);
      }
      if (sent && o.anyOf) problems.push(`${path} uses anyOf (unknown must be type [X, "null"])`);
      for (const [k, v] of Object.entries(o)) walk(v, `${path}.${k}`, sent);
    };
    for (const [name, s] of Object.entries({ ...SECTIONS, resolve: ResolveSchema })) {
      walk(z.toJSONSchema(s as z.ZodType, { target: "draft-7" }), `${name}(zod)`, false); // the definitions themselves
      const sent = strictJsonSchema(s as z.ZodType);
      walk(sent, `${name}(sent)`, true); // what Groq receives
      expect(sent.$schema).toBeUndefined();
      expect(JSON.stringify(sent).length / 4).toBeLessThan(600); // each schema under ~600 tokens
    }
    expect(problems).toEqual([]);
  });

  it("the walk catches a non-strict schema", () => {
    const js = z.toJSONSchema(z.object({ a: z.string().optional() }).loose(), { target: "draft-7" }) as { required?: string[]; additionalProperties?: unknown };
    expect(js.required ?? []).not.toContain("a");
    expect(js.additionalProperties).not.toBe(false);
  });

  it("nullable enum is sent as type [string, null] with null in the enum", () => {
    const js = strictJsonSchema(SECTIONS.review_gate) as { properties: { kind: { properties: { value: unknown } } } };
    expect(js.properties.kind.properties.value).toEqual({ type: ["string", "null"], enum: ["none", "optional_listing", "light_review", "app_review", "verification", "partner_program", "closed", null] });
  });

  it("sends text only, system first", () => {
    expect(toChatMessages("s", [{ role: "user", content: [{ type: "text", text: "a" }, { type: "text", text: "b" }] }])).toEqual([
      { role: "system", content: "s" }, { role: "user", content: "a\nb" },
    ]);
  });
});

describe("TPM pacing from real numbers", () => {
  const rl = (remaining: number, reset: string) => ({ "x-ratelimit-limit-tokens": "8000", "x-ratelimit-remaining-tokens": String(remaining), "x-ratelimit-reset-tokens": reset });

  it("parseDuration reads Groq's formats", () => {
    expect(parseDuration("7.66s")).toBeCloseTo(7_660);
    expect(parseDuration("2m59.56s")).toBeCloseTo(179_560);
    expect(parseDuration("250ms")).toBe(250);
    expect(parseDuration(null)).toBeNull();
  });

  it("TokenBucket: remaining + reset headers give availability and refill rate", () => {
    let t = 0;
    const b = new TokenBucket(8_000, () => t);
    expect(b.available()).toBe(8_000);
    b.fromHeaders(new Headers(rl(4_480, "26.4s"))); // the live Pipedrive numbers: refills 133.3 tokens/s
    expect(b.available()).toBe(4_480);
    expect(b.waitFor(4_000)).toBe(0);
    expect(b.waitFor(6_000)).toBe(Math.ceil(1_520 / (3_520 / 26_400)) + 250);
    t = 26_400;
    expect(b.available()).toBeCloseTo(8_000);
  });

  it("expected size learns from real usage instead of a fixed estimate", () => {
    const b = new TokenBucket();
    // +15% margin on every expected size
    expect(b.expected(8_000, 1_000)).toBe(Math.ceil((2_000 + 800) * 1.15));
    b.learn(8_000, 2_500, 300); // 3.2 chars per token, 300 completion tokens
    expect(b.expected(8_000, 1_000)).toBe(Math.ceil((2_500 + 360) * 1.15));
    expect(b.expected(8_000, 200)).toBe(Math.ceil((2_500 + 200) * 1.15)); // capped by max output
  });

  it("only waits when the next call won't fit, using the last response's headers", async () => {
    const c = clock(0);
    const bucket = new TokenBucket(8_000, c.now);
    const ok = (remaining: number) => ({ body: chat(JSON.stringify(RESOLVED)), headers: rl(remaining, `${((8_000 - remaining) / (8_000 / 60)).toFixed(2)}s`) });
    const { f, requests } = mockFetch([ok(7_000), ok(500), ok(7_900)]);
    const llm = groqLlm("openai/gpt-oss-20b", FAKE_KEY, f, { bucket, sleep: c.sleep, now: c.now });
    const waits: string[] = [];
    await llm.parse(params());
    expect(c.waits).toEqual([]); // fits: 7,000 left
    await llm.parse(params());
    expect(c.waits).toEqual([]); // still fits
    await llm.parse(params({ onWait: (_ms: number, why: string) => waits.push(why) }));
    expect(c.waits).toHaveLength(1); // only 500 left: waits for the refill
    expect(c.waits[0]!).toBeGreaterThan(0);
    expect(c.waits[0]!).toBeLessThan(20_000);
    expect(waits[0]).toMatch(/available \(Groq rate-limit headers\)/);
    expect(requests).toHaveLength(3);
  });

  it("never waits past the run deadline: throws ModelRateLimitError without sending", async () => {
    const c = clock(100_000);
    const bucket = new TokenBucket(8_000, c.now);
    bucket.fromHeaders(new Headers(rl(0, "60s")));
    const { f, requests } = mockFetch([]);
    const err = await groqLlm("openai/gpt-oss-20b", FAKE_KEY, f, { bucket, sleep: c.sleep, now: c.now }).parse(params({ deadline: 105_000 })).catch((e: Error) => e);
    expect(err).toBeInstanceOf(ModelRateLimitError);
    expect(requests).toHaveLength(0);
    expect(c.waits).toEqual([]);
  });

  it("separate buckets per model: an empty 120b bucket doesn't slow the 20b model", async () => {
    const c = clock(0);
    const big = new TokenBucket(8_000, c.now);
    big.fromHeaders(new Headers(rl(0, "60s")));
    const { f } = mockFetch([{ body: chat(JSON.stringify(RESOLVED)) }]);
    await groqLlm("openai/gpt-oss-20b", FAKE_KEY, f, { bucket: new TokenBucket(8_000, c.now), sleep: c.sleep, now: c.now }).parse(params());
    expect(c.waits).toEqual([]);
  });
});

describe("per-call timing", () => {
  it("reports waiting, request, response and Groq's own queue and total time for each attempt", async () => {
    const c = clock(0);
    const slow = (async () => { await c.sleep(1_500); return new Response(JSON.stringify(chat(JSON.stringify(RESOLVED))), { status: 200 }); }) as unknown as typeof fetch;
    const timings: unknown[] = [];
    await groqLlm("openai/gpt-oss-120b", FAKE_KEY, slow, { bucket: new TokenBucket(8_000, c.now), sleep: c.sleep, now: c.now }).parse(params({ onTiming: (t: unknown) => timings.push(t) }));
    expect(timings).toEqual([{ model: "openai/gpt-oss-120b", attempt: 1, status: 200, waiting_ms: 0, request_ms: 1_500, response_ms: 0, queued_ms: 12, server_ms: 457, prompt_tokens: 1200, completion_tokens: 80 }]);
  });

  it("reports a timed-out attempt too (status error), then rethrows", async () => {
    const c = clock(0);
    const hang = (async () => { await c.sleep(60_000); throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }); }) as unknown as typeof fetch;
    const timings: { status: unknown; request_ms: number; error?: string }[] = [];
    const err = await groqLlm("openai/gpt-oss-120b", FAKE_KEY, hang, { bucket: new TokenBucket(8_000, c.now), sleep: c.sleep, now: c.now }).parse(params({ onTiming: (t: never) => timings.push(t) })).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect(timings).toEqual([expect.objectContaining({ status: "error", request_ms: 60_000, error: "TimeoutError: The operation was aborted due to timeout" })]);
  });

  it("a 429 then success: two attempts, the second carrying the retry-after wait", async () => {
    const c = clock(0);
    const { f } = mockFetch([{ status: 429, headers: { "retry-after": "3" }, body: { error: { message: "rate" } } }, { body: chat(JSON.stringify(RESOLVED)) }]);
    const timings: { attempt: number; status: unknown; waiting_ms: number }[] = [];
    await groqLlm("openai/gpt-oss-120b", FAKE_KEY, f, { bucket: new TokenBucket(8_000, c.now), sleep: c.sleep, now: c.now }).parse(params({ onTiming: (t: never) => timings.push(t) }));
    expect(timings.map((t) => [t.attempt, t.status, t.waiting_ms])).toEqual([[1, 429, 0], [2, 200, 3_000]]);
  });
});

describe("429 handling", () => {
  const limited = { status: 429, headers: { "retry-after": "7" }, body: { error: { message: "Rate limit reached for model `openai/gpt-oss-120b` in organization `org_0fake0test0id00000000000` on tokens per minute (TPM): Limit 8000. Please try again in 6.5s." } } };

  it("waits for retry-after once, then resends", async () => {
    const c = clock();
    const { f, requests } = mockFetch([limited, { body: chat(JSON.stringify(RESOLVED)) }]);
    const r = await groqLlm("openai/gpt-oss-120b", FAKE_KEY, f, { bucket: new TokenBucket(8_000, c.now), sleep: c.sleep, now: c.now }).parse(params());
    expect(r.parsed).toEqual(RESOLVED);
    expect(c.waits).toEqual([7_000]);
    expect(requests).toHaveLength(2);
  });

  it("a second 429 -> ModelRateLimitError (\"model rate limit\"), never a loop, org id redacted", async () => {
    const c = clock();
    const { f, requests } = mockFetch([limited, limited]);
    const err = (await groqLlm("openai/gpt-oss-120b", FAKE_KEY, f, { bucket: new TokenBucket(8_000, c.now), sleep: c.sleep, now: c.now }).parse(params()).catch((e: Error) => e)) as Error;
    expect(err).toBeInstanceOf(ModelRateLimitError);
    expect(err.message).toMatch(/^model rate limit/);
    expect(err.message).toContain("org_[redacted]");
    expect(err.message).not.toContain("org_0fake");
    expect(requests).toHaveLength(2);
  });

  it("a retry-after past the run deadline -> ModelRateLimitError without waiting", async () => {
    const c = clock();
    const { f, requests } = mockFetch([limited]);
    const err = await groqLlm("openai/gpt-oss-120b", FAKE_KEY, f, { bucket: new TokenBucket(8_000, c.now), sleep: c.sleep, now: c.now }).parse(params({ deadline: 3_000 })).catch((e: Error) => e);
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
    const err = (await groqLlm("openai/gpt-oss-120b", FAKE_KEY, f, { bucket: new TokenBucket() }).parse(params()).catch((e: Error) => e)) as Error;
    expect(err.message).toContain("org_[redacted]");
    expect(err.message).not.toContain("org_0fake");
  });
});
