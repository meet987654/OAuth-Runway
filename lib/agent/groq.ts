/**
 * Groq adapter behind the same Llm interface as the Anthropic one (PRD deviation, see docs/CORRECTIONS.md).
 * Groq speaks the OpenAI chat-completions format; this sends Anthropic-shaped messages as chat messages and
 * returns an Anthropic-shaped message, so the pipeline never sees the difference.
 *
 * - Structured output: response_format json_schema, strict: true. Per Groq's docs only openai/gpt-oss-20b and
 *   openai/gpt-oss-120b support strict mode.
 * - TPM pacing from real numbers: Groq's x-ratelimit-remaining-tokens / x-ratelimit-reset-tokens headers (always
 *   sent, per model, per organisation) give the tokens available now and the refill rate. A call waits only when its
 *   expected size (prompt chars calibrated by real usage + average real completion) won't fit.
 * - 429: wait for retry-after ONCE and resend; a second 429 throws ModelRateLimitError. Never loops.
 * - 400 output_parse_failed / schema mismatch: throws ModelOutputError (the pipeline retries once with a shorter prompt).
 * - Errors never carry the key, and org ids are redacted.
 */
import { noteGroq } from "./quota";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { ModelOutputError, ModelRateLimitError, type CallTiming, type Llm, type ParseParams } from "./llm";
import { redactIds } from "./redact";

export const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
export const GROQ_RESOLVE_MODEL = "openai/gpt-oss-20b";
export const GROQ_EXTRACT_MODEL = "openai/gpt-oss-120b";
/** Extraction fallback when the primary model is rate limited (429 with a retry-after past the run budget). */
export const GROQ_EXTRACT_FALLBACK_MODEL = "openai/gpt-oss-20b";
/**
 * Opt-in only (GROQ_EXTRACT_ALT_MODEL=qwen/qwen3.8-27b): alternate sections with a second model. Not the default:
 * qwen's free tier allows 1,000 output tokens per minute while the scopes section asks for ~1,200, and it returned
 * malformed JSON (failed_generation) in live runs on 2026-12-05.
 */
export const QWEN_MODEL = "qwen/qwen3.8-27b";
/** Models listed under strict mode (constrained decoding) at https://console.groq.com/docs/structured-outputs. */
const STRICT_MODELS = new Set(["openai/gpt-oss-20b", "openai/gpt-oss-120b", "qwen/qwen3.8-27b"]);
/** Free tier, per model (console.groq.com/docs/rate-limits): gpt-oss-20b and -120b are 8K TPM. */
export const DEFAULT_TPM = 8_000;
/** Safety margin on the expected size of the next call (the estimate ran low: five 429s in three runs). */
export const PACING_MARGIN = 1.15;

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
type ChatResponse = {
  id: string;
  model: string;
  choices: { finish_reason: string; message: { content: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number }; queue_time?: number; total_time?: number };
};

export class GroqError extends Error {
  constructor(public status: number, body: string, public code?: string) {
    super(redactIds(`Groq HTTP ${status}: ${body.slice(0, 600)}`));
    this.name = "GroqError";
  }
}

// ---------------------------------------------------------------- TPM pacing (per model, per process)

/** Groq durations: "7.66s", "2m59.56s", "1h2m3s", "250ms". */
export function parseDuration(v: string | null): number | null {
  if (!v) return null;
  const re = /(\d+(?:\.\d+)?)(ms|h|m|s)/g;
  let ms = 0;
  let any = false;
  for (const m of v.matchAll(re)) {
    any = true;
    const n = Number(m[1]);
    ms += m[2] === "h" ? n * 3_600_000 : m[2] === "m" ? n * 60_000 : m[2] === "s" ? n * 1000 : n;
  }
  return any ? ms : null;
}

/**
 * Token bucket fed by Groq's rate-limit headers. remaining-tokens is what's free now; reset-tokens is how long
 * until the bucket is full again, which gives the refill rate. Without headers it falls back to subtracting
 * the real usage from the response.
 */
export class TokenBucket {
  private remaining: number | null = null;
  private at = 0;
  private rate: number;
  /** Prompt chars per real prompt token, learned from usage. */
  charsPerToken = 4;
  private outs: number[] = [];
  constructor(public limit = DEFAULT_TPM, private now: () => number = Date.now) {
    this.rate = limit / 60_000;
  }
  available(): number {
    if (this.remaining === null) return this.limit;
    return Math.min(this.limit, this.remaining + (this.now() - this.at) * this.rate);
  }
  /** Reads x-ratelimit-*-tokens. Returns false if the response had none. */
  fromHeaders(h: Headers): boolean {
    const rem = h.get("x-ratelimit-remaining-tokens");
    if (rem === null || !Number.isFinite(Number(rem))) return false;
    const lim = Number(h.get("x-ratelimit-limit-tokens"));
    if (lim > 0) this.limit = lim;
    this.remaining = Number(rem);
    this.at = this.now();
    const reset = parseDuration(h.get("x-ratelimit-reset-tokens"));
    this.rate = reset && reset > 0 && this.limit > this.remaining ? (this.limit - this.remaining) / reset : this.limit / 60_000;
    return true;
  }
  /** Fallback when a response carried no headers: subtract real usage. */
  spend(tokens: number) {
    this.remaining = this.available() - tokens;
    this.at = this.now();
  }
  /** Learn from a real response: prompt chars per token, and completion size. */
  learn(promptChars: number, promptTokens: number, completionTokens: number) {
    if (promptTokens > 0) this.charsPerToken = promptChars / promptTokens;
    if (completionTokens > 0) this.outs = [...this.outs.slice(-4), completionTokens];
  }
  /** Expected tokens for the next call: prompt from chars, output from the average real completion (capped), plus a 15% margin. */
  expected(promptChars: number, maxOut: number): number {
    const out = this.outs.length ? Math.ceil((this.outs.reduce((a, b) => a + b, 0) / this.outs.length) * 1.2) : 800;
    return Math.ceil((Math.ceil(promptChars / this.charsPerToken) + Math.min(maxOut, out)) * PACING_MARGIN);
  }
  /** ms to wait until `need` tokens are available (0 = send now). */
  waitFor(need: number): number {
    const a = this.available();
    if (need <= a) return 0;
    return Math.ceil((Math.min(need, this.limit) - a) / this.rate) + 250;
  }
}

const buckets = new Map<string, TokenBucket>();
export const bucketFor = (model: string) => {
  let b = buckets.get(model);
  if (!b) buckets.set(model, (b = new TokenBucket(Number(process.env.GROQ_TPM_LIMIT) || DEFAULT_TPM)));
  return b;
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

/**
 * Zod -> JSON Schema for Groq strict mode. The Zod schemas are already strict (every property required, no extra
 * properties: tests check it); this only drops $schema and writes nullable enums as type: [X, "null"] instead of anyOf.
 */
export function strictJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const js = z.toJSONSchema(schema, { target: "draft-7" }) as Record<string, unknown>;
  delete js.$schema;
  const walk = (n: unknown): unknown => {
    if (Array.isArray(n)) return n.map(walk);
    if (!n || typeof n !== "object") return n;
    const o = Object.fromEntries(Object.entries(n as Record<string, unknown>).map(([k, v]) => [k, walk(v)]));
    const any = o.anyOf as Record<string, unknown>[] | undefined;
    if (Array.isArray(any) && any.length === 2 && any.some((x) => x.type === "null")) {
      const other = any.find((x) => x.type !== "null")!;
      if (typeof other.type === "string" && other.type !== "object" && other.type !== "array") {
        const { anyOf: _drop, ...rest } = o;
        return { ...rest, ...other, type: [other.type, "null"], ...(Array.isArray(other.enum) ? { enum: [...other.enum, null] } : {}) };
      }
    }
    return o;
  };
  return walk(js) as Record<string, unknown>;
}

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
  opts: { bucket?: TokenBucket; sleep?: (ms: number) => Promise<void>; now?: () => number } = {},
): Llm {
  if (!apiKey) throw new Error("GROQ_API_KEY is not set");
  const bucket = opts.bucket ?? bucketFor(model);
  const wait = opts.sleep ?? sleep;
  const now = opts.now ?? Date.now;

  /** One timed HTTP attempt. Reports timing even when it throws (timeout, network). */
  const send = async (body: Record<string, unknown>, timeoutMs: number, attempt: number, waitingMs: number, onTiming?: (t: CallTiming) => void) => {
    const t0 = now();
    let t1 = t0;
    const report = (status: CallTiming["status"], text: string | null, error?: string) => {
      let usage: ChatResponse["usage"] | undefined;
      if (text && status === 200) try { usage = (JSON.parse(text) as ChatResponse).usage; } catch { /* reported below as a parse failure */ }
      onTiming?.({
        model, attempt, status, waiting_ms: Math.round(waitingMs), request_ms: t1 - t0, response_ms: now() - t1,
        queued_ms: usage?.queue_time !== undefined ? Math.round(usage.queue_time * 1000) : null,
        server_ms: usage?.total_time !== undefined ? Math.round(usage.total_time * 1000) : null,
        prompt_tokens: usage?.prompt_tokens ?? null, completion_tokens: usage?.completion_tokens ?? null,
        ...(error ? { error: redactIds(error).slice(0, 200) } : {}),
      });
    };
    try {
      const res = await doFetch(GROQ_URL, {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({ model, ...body }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      t1 = now();
      const text = await res.text();
      report(res.status, text);
      return { res, text };
    } catch (e) {
      if (t1 === t0) t1 = now();
      report("error", null, `${(e as Error).name}: ${(e as Error).message}`);
      throw e;
    }
  };

  return {
    model,
    async parse<T>(p: ParseParams<T>) {
      const body = {
        messages: toChatMessages(p.system, p.messages),
        response_format: { type: "json_schema", json_schema: { name: "output", strict: STRICT_MODELS.has(model), schema: strictJsonSchema(p.schema) } },
        max_completion_tokens: p.maxTokens,
        ...(model.startsWith("openai/gpt-oss") ? { reasoning_effort: p.effort } : {}),
        // Qwen 3.8: thinking depth via reasoning_effort; "hidden" returns only the final answer (Groq model page).
        ...(model.startsWith("qwen/") ? { reasoning_effort: p.effort, reasoning_format: "hidden" } : {}),
      };
      const chars = JSON.stringify(body.messages).length + JSON.stringify(body.response_format).length;
      const need = bucket.expected(chars, p.maxTokens);
      const deadline = p.deadline ?? Infinity;

      const ms = bucket.waitFor(need);
      let waited = 0;
      if (ms > 0) {
        if (now() + ms > deadline) throw new ModelRateLimitError(`model rate limit: ${model} needs ${Math.ceil(ms / 1000)} s for ~${need} tokens to free up, past the run budget`);
        p.onWait?.(ms, `${model}: next call ~${need} tokens, ${Math.floor(bucket.available())} of ${bucket.limit} available (Groq rate-limit headers)`);
        await wait(ms);
        waited = ms;
      }

      let attempt = 0;
      const call = async (waitingMs: number) => {
        const r = await send(body, p.timeoutMs, ++attempt, waitingMs, p.onTiming);
        bucket.fromHeaders(r.res.headers);
        noteGroq(model, r.res.headers, r.res.status, r.res.status === 429 ? retryAfterMs(r.res.headers, r.text) : undefined, now());
        return r;
      };
      let { res, text } = await call(waited);
      if (res.status === 429) {
        const after = retryAfterMs(res.headers, text);
        if (now() + after > deadline) throw new ModelRateLimitError(redactIds(`model rate limit: ${model} 429, retry-after ${Math.ceil(after / 1000)} s is past the run budget`));
        p.onWait?.(after, `${model} returned 429; waiting retry-after once`);
        await wait(after);
        ({ res, text } = await call(after));
        if (res.status === 429) throw new ModelRateLimitError(redactIds(`model rate limit: ${model} 429 twice: ${text.slice(0, 300)}`));
      }
      if (!res.ok) {
        let code: string | undefined;
        try { code = (JSON.parse(text) as { error?: { code?: string } }).error?.code; } catch { /* not JSON */ }
        if (res.status === 400 && (code === "output_parse_failed" || code === "json_validate_failed")) {
          throw new ModelOutputError(redactIds(`Groq 400 ${code}: ${text.slice(0, 300)}`));
        }
        throw new GroqError(res.status, text, code);
      }
      const r = JSON.parse(text) as ChatResponse;
      const promptTokens = (r.usage?.prompt_tokens ?? 0) - (r.usage?.prompt_tokens_details?.cached_tokens ?? 0);
      const completion = r.usage?.completion_tokens ?? 0;
      if (!res.headers.has("x-ratelimit-remaining-tokens")) bucket.spend(promptTokens + completion);
      bucket.learn(chars, r.usage?.prompt_tokens ?? 0, completion);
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
