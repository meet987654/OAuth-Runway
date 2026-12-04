import { describe, expect, it } from "vitest";
import { z } from "zod";
import { DraftSchema, ResolveSchema } from "@/lib/agent/draft";
import { GroqError, groqLlm, strictJsonSchema, toChatMessages } from "@/lib/agent/groq";

const FAKE_KEY = ["gsk", "fake", "key"].join("_"); // built at runtime so a repo secret scan stays clean

function mockFetch(responses: { status?: number; body: unknown }[]) {
  const requests: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    requests.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    const r = responses.shift()!;
    return new Response(typeof r.body === "string" ? r.body : JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as unknown as typeof fetch;
  return { f, requests };
}

const chat = (message: object, finish = "stop") => ({
  id: "c1", model: "openai/gpt-oss-120b",
  choices: [{ finish_reason: finish, message }],
  usage: { prompt_tokens: 1200, completion_tokens: 80, prompt_tokens_details: { cached_tokens: 200 } },
});

describe("Groq adapter", () => {
  it("defaults to openai/gpt-oss-120b", () => {
    expect(groqLlm(undefined, FAKE_KEY).model).toBe("openai/gpt-oss-120b");
  });

  it("translates a tool turn both ways (tool_calls -> tool_use, tool results -> role tool)", async () => {
    const { f, requests } = mockFetch([{ body: chat({ content: null, tool_calls: [{ id: "call_1", function: { name: "fetch_page", arguments: '{"url":"https://x.test/a"}' } }] }, "tool_calls") }]);
    const llm = groqLlm("openai/gpt-oss-120b", FAKE_KEY, f);
    const m = await llm.turn({
      system: "sys",
      messages: [
        { role: "user", content: "research Acme" },
        { role: "assistant", content: [{ type: "tool_use", id: "call_0", name: "search", input: { query: "acme oauth" } }] },
        { role: "user", content: [{ type: "tool_result", tool_use_id: "call_0", content: "[]" }] },
      ],
      tools: [{ name: "fetch_page", description: "d", input_schema: { type: "object", properties: { url: { type: "string" } }, required: ["url"] } }],
      effort: "low", maxTokens: 4000, timeoutMs: 5000,
    });
    expect(m.stop_reason).toBe("tool_use");
    expect(m.content[0]).toMatchObject({ type: "tool_use", id: "call_1", name: "fetch_page", input: { url: "https://x.test/a" } });
    expect(m.usage).toMatchObject({ input_tokens: 1000, cache_read_input_tokens: 200, output_tokens: 80 });
    const body = requests[0]!.body;
    expect(body.model).toBe("openai/gpt-oss-120b");
    expect(body.reasoning_effort).toBe("low");
    expect(body.response_format).toBeUndefined(); // tools and structured outputs can't be combined on Groq
    expect((body.messages as { role: string }[]).map((x) => x.role)).toEqual(["system", "user", "assistant", "tool"]);
    expect((body.tools as { function: { name: string } }[])[0]!.function.name).toBe("fetch_page");
  });

  it("parse() sends a strict json_schema and validates the reply with Zod", async () => {
    const reply = { is_real_app: false, reason: "unknown", app_name: "Flurbix Cloud", homepage: null, developer_docs_url: null, oauth_hosts: [], composio_slug_guesses: [] };
    const { f, requests } = mockFetch([{ body: chat({ content: JSON.stringify(reply) }) }]);
    const r = await groqLlm("openai/gpt-oss-120b", FAKE_KEY, f).parse({ system: "s", messages: [{ role: "user", content: "q" }], schema: ResolveSchema, effort: "low", maxTokens: 500, timeoutMs: 5000 });
    expect(r.parsed).toEqual(reply);
    const rf = requests[0]!.body.response_format as { type: string; json_schema: { strict: boolean; schema: Record<string, unknown> } };
    expect(rf.type).toBe("json_schema");
    expect(rf.json_schema.strict).toBe(true);
    expect(requests[0]!.body.tools).toBeUndefined();
  });

  it("parse() throws (so the pipeline retries) when the reply doesn't match the schema", async () => {
    const { f } = mockFetch([{ body: chat({ content: '{"is_real_app":"maybe"}' }) }]);
    await expect(groqLlm("openai/gpt-oss-120b", FAKE_KEY, f).parse({ system: "s", messages: [{ role: "user", content: "q" }], schema: ResolveSchema, effort: "low", maxTokens: 500, timeoutMs: 5000 })).rejects.toThrow(/not valid against the schema/);
  });

  it("surfaces Groq's HTTP error raw and never includes the key", async () => {
    const { f } = mockFetch([{ status: 429, body: { error: { message: "Rate limit reached for model openai/gpt-oss-120b", type: "tokens" } } }]);
    const err = await groqLlm("openai/gpt-oss-120b", FAKE_KEY, f).turn({ system: "s", messages: [{ role: "user", content: "q" }], tools: [], effort: "low", maxTokens: 10, timeoutMs: 5000 }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(GroqError);
    expect((err as Error).message).toMatch(/Groq HTTP 429: .*Rate limit reached/);
    expect((err as Error).message).not.toContain(FAKE_KEY);
  });

  it("strict schema: every object requires all its properties and forbids extras", () => {
    const js = strictJsonSchema(DraftSchema);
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
    expect(strictJsonSchema(z.object({ a: z.string().nullable() }))).toMatchObject({ required: ["a"], additionalProperties: false });
  });

  it("keeps the Anthropic message order when converting user text + tool results", () => {
    const msgs = toChatMessages("s", [{ role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "x", is_error: true }, { type: "text", text: "next" }] }]);
    expect(msgs).toEqual([{ role: "system", content: "s" }, { role: "tool", tool_call_id: "t1", content: "ERROR: x" }, { role: "user", content: "next" }]);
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
    const { f } = mockFetch([{ status: 429, body: { error: { message: "Rate limit reached for model `openai/gpt-oss-120b` in organization `org_0fake0test0id00000000000`" } } }]);
    const err = (await groqLlm("openai/gpt-oss-120b", FAKE_KEY, f).turn({ system: "s", messages: [{ role: "user", content: "q" }], tools: [], effort: "low", maxTokens: 10, timeoutMs: 5000 }).catch((e: Error) => e)) as Error;
    expect(err.message).toContain("org_[redacted]");
    expect(err.message).not.toContain("org_0fake");
  });
});
