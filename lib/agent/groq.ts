/**
 * Groq adapter behind the same Llm interface as the Anthropic one (PRD deviation, see docs/CORRECTIONS.md).
 * Groq speaks the OpenAI chat-completions format; this sends Anthropic-shaped messages as chat messages and
 * returns an Anthropic-shaped message, so the pipeline never sees the difference.
 *
 * - Structured output: response_format json_schema, strict: true. Per Groq's docs only openai/gpt-oss-20b and
 *   openai/gpt-oss-120b support strict mode.
 * - TPM pacing: tokens used per model in the last 60 s are tracked (rate limits are per model, per organisation),
 *   and a call waits before sending when it wouldn't fit.
 * - 429: wait for retry-after ONCE and resend; a second 429 throws ModelRateLimitError. Never loops.
 * - 400 output_parse_failed / schema mismatch: throws ModelOutputError (the pipeline retries once with a shorter prompt).
 * - Errors never carry the key, and org ids are redacted.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { ModelOutputError, ModelRateLimitError, type Llm, type ParseParams } from "./llm";
import { redactIds } from "./redact";

export const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
export const GROQ_RESOLVE_MODEL = "openai/gpt-oss-20b";
export const GROQ_EXTRACT_MODEL = "openai/gpt-oss-120b";
const STRICT_MODELS = new Set(["openai/gpt-oss-20b", "openai/gpt-oss-120b"]);
/** Free tier, per model (console.groq.com/docs/rate-limits): gpt-oss-20b and -120b are 8K TPM. */
export const DEFAULT_TPM = 8_000;

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
type ChatResponse = {
  id: string;
  model: string;
  choices: { finish_reason: string; message: { content: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
};

export class GroqError extends Error {
  constructor(public status: number, body: string, public code?: string) {
    super(redactIds(`Groq HTTP ${status}: ${body.slice(0, 600)}`));
    this.name = "GroqError";
  }
}

// ---------------------------------------------------------------- TPM pacer (per model, per process)

export class TpmPacer {
  private log: { t: number; tokens: number }[] = [];
  constructor(public limit = DEFAULT_TPM, private now: () => number = Date.now) {}
  used(): number {
    const cut = this.now() - 60_000;
    this.log = this.log.filter((e) => e.t > cut);
    return this.log.reduce((a, e) => a + e.tokens, 0);
  }
  /** How long to wait before `tokens` more fit in the last-60-s window (0 = send now). */
  waitFor(tokens: number): number {
    let used = this.used();
    const budget = Math.floor(this.limit * 0.95);
    if (used + tokens <= budget || this.log.length === 0) return 0;
    for (const e of this.log) {
      used -= e.tokens;
      if (used + tokens <= budget) return Math.max(0, e.t + 60_000 - this.now()) + 250;
    }
    return Math.max(0, this.log[this.log.length - 1]!.t + 60_000 - this.now()) + 250;
  }
  record(tokens: number, at = this.now()) {
    this.log.push({ t: at, tokens });
  }
}

const pacers = new Map<string, TpmPacer>();
export const pacerFor = (model: string) => {
  let p = pacers.get(model);
  if (!p) pacers.set(model, (p = new TpmPacer(Number(process.env.GROQ_TPM_LIMIT) || DEFAULT_TPM)));
  return p;
};

// ---------------------------------------------------------------- translation

export function toChatMessages(system: string, messages: Anthropic.Beta.BetaMessageParam[]): ChatMessage[] {
  const text = (c: Anthropic.Beta.BetaMessageParam["content"]) =>
    typeof c === "string" ? c : (c ?? []).map((b) => ("text" in b && typeof b.text === "string" ? b.text : "")).filter(Boolean).join("\n");
  return [{ role: "system", content: system }, ...messages.map((m) => ({ role: m.role, content: text(m.content) }) as ChatMessage)];
}

export function fromChatResponse(r: ChatResponse): Anthropic.Beta.BetaMessage {
  const choice = r.choices[0];
  const cached = r.usage?.prompt_tokens_details?.cached_tokens ?? 0;
  return {
    id: r.id, type: "message", role: "assistant", model: r.model,
    content: choice?.message.content ? [{ type: "text", text: choice.message.content, citations: null }] : [],
    stop_reason: choice?.finish_reason === "length" ? "max_tokens" : "end_turn", stop_sequence: null,
    usage: { input_tokens: (r.usage?.prompt_tokens ?? 0) - cached, output_tokens: r.usage?.completion_tokens ?? 0, cache_read_input_tokens: cached, cache_creation_input_tokens: 0 },
  } as unknown as Anthropic.Beta.BetaMessage;
}

/** Zod -> JSON Schema for Groq strict mode: every object requires all its properties, no extras. */
export function strictJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const js = z.toJSONSchema(schema, { target: "draft-7" }) as Record<string, unknown>;
  delete js.$schema;
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (!n || typeof n !== "object") return;
    const o = n as Record<string, unknown>;
    if (o.type === "object" && o.properties && typeof o.properties === "object") {
      o.required = Object.keys(o.properties);
      o.additionalProperties = false;
    }
    Object.values(o).forEach(walk);
  };
  walk(js);
  return js;
}

/** ~4 chars per token, plus the expected output. Only used for pacing; actual usage replaces it. */
export const estimateTokens = (body: unknown, maxOut: number) => Math.ceil(JSON.stringify(body).length / 4) + Math.min(maxOut, 1_500);

/** Seconds from retry-after, else from Groq's "try again in 21.285s" text, else 20 s. */
export function retryAfterMs(headers: Headers, body: string): number {
  const h = Number(headers.get("retry-after"));
  if (Number.isFinite(h) && h > 0) return h * 1000;
  const m = body.match(/try again in (?:(\d+)m)?([\d.]+)s/i);
  if (m) return (Number(m[1] ?? 0) * 60 + Number(m[2])) * 1000;
  return 20_000;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- client

export function groqLlm(
  model = process.env.GROQ_MODEL || GROQ_EXTRACT_MODEL,
  apiKey = process.env.GROQ_API_KEY,
  doFetch: typeof fetch = fetch,
  opts: { pacer?: TpmPacer; sleep?: (ms: number) => Promise<void>; now?: () => number } = {},
): Llm {
  if (!apiKey) throw new Error("GROQ_API_KEY is not set");
  const pacer = opts.pacer ?? pacerFor(model);
  const wait = opts.sleep ?? sleep;
  const now = opts.now ?? Date.now;

  const send = async (body: Record<string, unknown>, timeoutMs: number) => {
    const res = await doFetch(GROQ_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ model, ...body }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { res, text: await res.text() };
  };

  return {
    model,
    async parse<T>(p: ParseParams<T>) {
      const body = {
        messages: toChatMessages(p.system, p.messages),
        response_format: { type: "json_schema", json_schema: { name: "output", strict: STRICT_MODELS.has(model), schema: strictJsonSchema(p.schema) } },
        max_completion_tokens: p.maxTokens,
        ...(model.startsWith("openai/gpt-oss") ? { reasoning_effort: p.effort } : {}),
      };
      const est = estimateTokens(body, p.maxTokens);
      const deadline = p.deadline ?? Infinity;

      const ms = pacer.waitFor(est);
      if (ms > 0) {
        if (now() + ms > deadline) throw new ModelRateLimitError(`model rate limit: ${model} needs ${Math.ceil(ms / 1000)} s of TPM headroom, past the run budget`);
        p.onWait?.(ms, `${model} TPM pacing (${pacer.used()} of ${pacer.limit} tokens used in the last minute, ~${est} needed)`);
        await wait(ms);
      }

      let { res, text } = await send(body, p.timeoutMs);
      if (res.status === 429) {
        const after = retryAfterMs(res.headers, text);
        if (now() + after > deadline) throw new ModelRateLimitError(redactIds(`model rate limit: ${model} 429, retry-after ${Math.ceil(after / 1000)} s is past the run budget`));
        p.onWait?.(after, `${model} returned 429; waiting retry-after once`);
        await wait(after);
        ({ res, text } = await send(body, p.timeoutMs));
        if (res.status === 429) throw new ModelRateLimitError(redactIds(`model rate limit: ${model} 429 twice: ${text.slice(0, 300)}`));
      }
      if (!res.ok) {
        let code: string | undefined;
        try { code = (JSON.parse(text) as { error?: { code?: string } }).error?.code; } catch { /* not JSON */ }
        if (res.status === 400 && (code === "output_parse_failed" || code === "json_validate_failed")) {
          pacer.record(est);
          throw new ModelOutputError(redactIds(`Groq 400 ${code}: ${text.slice(0, 300)}`));
        }
        throw new GroqError(res.status, text, code);
      }
      const r = JSON.parse(text) as ChatResponse;
      const used = (r.usage?.prompt_tokens ?? 0) - (r.usage?.prompt_tokens_details?.cached_tokens ?? 0) + (r.usage?.completion_tokens ?? 0);
      pacer.record(used || est);
      const message = fromChatResponse(r);
      const content = r.choices[0]?.message.content ?? "";
      let json: unknown;
      try {
        json = JSON.parse(content);
      } catch {
        throw new ModelOutputError(`output is not JSON: ${content.slice(0, 200)}`);
      }
      const v = p.schema.safeParse(json);
      if (!v.success) throw new ModelOutputError(`schema mismatch: ${v.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
      return { parsed: v.data, message };
    },
  };
}
