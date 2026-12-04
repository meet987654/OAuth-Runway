/**
 * Groq adapter behind the same Llm interface as the Anthropic one (PRD deviation, see docs/CORRECTIONS.md).
 * Groq speaks the OpenAI chat-completions format, so this translates both ways:
 *   Anthropic-shaped messages/tools in  ->  chat-completions request
 *   chat-completions response           ->  Anthropic-shaped BetaMessage out
 * The pipeline never sees the difference.
 *
 * Structured output: response_format json_schema with strict: true (constrained decoding).
 * Per Groq's docs only openai/gpt-oss-20b and openai/gpt-oss-120b support strict mode, and
 * tool use / streaming can't be combined with it: turn() uses tools, parse() uses the schema.
 * No silent retries: an HTTP error is thrown with Groq's status and message (never the key).
 */
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { Llm } from "./llm";
import { redactIds } from "./redact";

export const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
export const GROQ_DEFAULT_MODEL = "openai/gpt-oss-120b";
const STRICT_MODELS = new Set(["openai/gpt-oss-20b", "openai/gpt-oss-120b"]);

type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[] }
  | { role: "tool"; tool_call_id: string; content: string };

type ChatResponse = {
  id: string;
  model: string;
  choices: { finish_reason: string; message: { content: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
};

export class GroqError extends Error {
  constructor(public status: number, body: string) {
    super(redactIds(`Groq HTTP ${status}: ${body.slice(0, 600)}`));
    this.name = "GroqError";
  }
}

// ---------------------------------------------------------------- translation

const blockText = (c: unknown): string =>
  typeof c === "string" ? c : Array.isArray(c) ? c.map((b) => (b && typeof b === "object" && "text" in b ? String((b as { text: unknown }).text) : "")).join("\n") : "";

export function toChatMessages(system: string, messages: Anthropic.Beta.BetaMessageParam[]): ChatMessage[] {
  const out: ChatMessage[] = [{ role: "system", content: system }];
  for (const m of messages) {
    if (typeof m.content === "string") {
      out.push(m.role === "assistant" ? { role: "assistant", content: m.content } : { role: "user", content: m.content });
      continue;
    }
    if (m.role === "assistant") {
      const text = m.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("\n");
      const calls = m.content.filter((b) => b.type === "tool_use").map((b) => {
        const t = b as Anthropic.Beta.BetaToolUseBlockParam;
        return { id: t.id, type: "function" as const, function: { name: t.name, arguments: JSON.stringify(t.input ?? {}) } };
      });
      out.push({ role: "assistant", content: text || null, ...(calls.length ? { tool_calls: calls } : {}) });
      continue;
    }
    // user turn: tool results become role "tool" messages, the rest is user text
    const texts: string[] = [];
    for (const b of m.content ?? []) {
      if (b.type === "tool_result") {
        const r = b as Anthropic.Beta.BetaToolResultBlockParam;
        out.push({ role: "tool", tool_call_id: r.tool_use_id, content: (r.is_error ? "ERROR: " : "") + blockText(r.content) });
      } else if (b.type === "text") texts.push((b as { text: string }).text);
    }
    if (texts.length) out.push({ role: "user", content: texts.join("\n") });
  }
  return out;
}

export function toChatTools(tools: Anthropic.Beta.BetaTool[]) {
  return tools.map((t) => ({ type: "function" as const, function: { name: t.name, description: t.description ?? "", parameters: t.input_schema } }));
}

const STOP: Record<string, Anthropic.Beta.BetaMessage["stop_reason"]> = { tool_calls: "tool_use", length: "max_tokens", stop: "end_turn" };

export function fromChatResponse(r: ChatResponse): Anthropic.Beta.BetaMessage {
  const choice = r.choices[0];
  const content: unknown[] = [];
  if (choice?.message.content) content.push({ type: "text", text: choice.message.content, citations: null });
  for (const call of choice?.message.tool_calls ?? []) {
    let input: unknown;
    try {
      input = JSON.parse(call.function.arguments || "{}");
    } catch {
      input = { __invalid_json: call.function.arguments };
    }
    content.push({ type: "tool_use", id: call.id, name: call.function.name, input });
  }
  const cached = r.usage?.prompt_tokens_details?.cached_tokens ?? 0;
  return {
    id: r.id, type: "message", role: "assistant", model: r.model, content,
    stop_reason: STOP[choice?.finish_reason ?? "stop"] ?? "end_turn", stop_sequence: null,
    usage: { input_tokens: (r.usage?.prompt_tokens ?? 0) - cached, output_tokens: r.usage?.completion_tokens ?? 0, cache_read_input_tokens: cached, cache_creation_input_tokens: 0 },
  } as unknown as Anthropic.Beta.BetaMessage;
}

/**
 * Zod -> JSON Schema that satisfies Groq strict mode: every object lists all its properties
 * as required and sets additionalProperties: false (nullable fields stay required, typed null-able).
 */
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

// ---------------------------------------------------------------- client

export function groqLlm(model = process.env.GROQ_MODEL || GROQ_DEFAULT_MODEL, apiKey = process.env.GROQ_API_KEY, doFetch: typeof fetch = fetch): Llm {
  if (!apiKey) throw new Error("GROQ_API_KEY is not set");
  const call = async (body: Record<string, unknown>, timeoutMs: number): Promise<ChatResponse> => {
    const res = await doFetch(GROQ_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ model, ...body }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    if (!res.ok) throw new GroqError(res.status, text);
    return JSON.parse(text) as ChatResponse;
  };
  // gpt-oss models take reasoning_effort; other models would reject it.
  const effort = (e: string) => (model.startsWith("openai/gpt-oss") ? { reasoning_effort: e } : {});
  return {
    model,
    async turn(p) {
      const r = await call({
        messages: toChatMessages(p.system, p.messages),
        tools: toChatTools(p.tools),
        tool_choice: "auto",
        max_completion_tokens: p.maxTokens,
        ...effort(p.effort),
      }, p.timeoutMs);
      return fromChatResponse(r);
    },
    async parse(p) {
      const r = await call({
        messages: toChatMessages(p.system, p.messages),
        response_format: { type: "json_schema", json_schema: { name: "output", strict: STRICT_MODELS.has(model), schema: strictJsonSchema(p.schema) } },
        max_completion_tokens: p.maxTokens,
        ...effort(p.effort),
      }, p.timeoutMs);
      const message = fromChatResponse(r);
      const text = r.choices[0]?.message.content ?? "";
      let parsed: unknown = null;
      try {
        const v = p.schema.safeParse(JSON.parse(text));
        parsed = v.success ? v.data : null;
        if (!v.success) throw new Error(`schema mismatch: ${v.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
      } catch (e) {
        throw new Error(`Groq output not valid against the schema: ${(e as Error).message}`);
      }
      return { parsed: parsed as never, message };
    },
  };
}
