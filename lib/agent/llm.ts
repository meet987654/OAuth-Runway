import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";

export type Effort = "low" | "medium" | "high";

export type ParseParams<T> = {
  system: string;
  messages: Anthropic.Beta.BetaMessageParam[];
  schema: z.ZodType<T>;
  effort: Effort;
  maxTokens: number;
  timeoutMs: number;
  /** Absolute ms epoch after which the client must not wait or send (run budget). */
  deadline?: number;
  /** Told about any pacing wait, so the UI can stream it. */
  onWait?: (ms: number, why: string) => void;
};

/** One structured-output call. Tests pass a fake; production uses the Anthropic or Groq client. */
export interface Llm {
  model: string;
  parse<T>(p: ParseParams<T>): Promise<{ parsed: T | null; message: Anthropic.Beta.BetaMessage }>;
}

/** The model hit its rate limit twice for one call (or the wait didn't fit the run budget). */
export class ModelRateLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelRateLimitError";
  }
}
/** The model's output couldn't be parsed or didn't match the schema. */
export class ModelOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelOutputError";
  }
}

export class RefusalError extends Error {
  constructor(category: string | null | undefined) {
    super(`model declined the request (${category ?? "no category"})`);
    this.name = "RefusalError";
  }
}

/**
 * Claude via the official SDK. Model from ANTHROPIC_MODEL (default claude-opus-5-5).
 * Server-side refusal fallbacks are on ("default" routing); thinking is adaptive (the default on current models).
 */
export function anthropicLlm(model = process.env.ANTHROPIC_MODEL || "claude-opus-5-5", client = new Anthropic({ maxRetries: 1 })): Llm {
  const fallback = { betas: ["server-side-fallback-2026-07-01"] as Anthropic.Beta.AnthropicBeta[], fallbacks: "default" as const };
  return {
    model,
    async parse(p) {
      const m = await client.beta.messages.parse(
        {
          ...fallback,
          model,
          max_tokens: p.maxTokens,
          system: [{ type: "text", text: p.system, cache_control: { type: "ephemeral" } }],
          messages: p.messages,
          output_config: { effort: p.effort, format: betaZodOutputFormat(p.schema) },
        },
        { timeout: p.timeoutMs },
      );
      if (m.stop_reason === "refusal") throw new RefusalError(m.stop_details?.category);
      if (!m.parsed_output) throw new ModelOutputError("no parsed output");
      return { parsed: m.parsed_output as never, message: m };
    },
  };
}

export type Models = {
  provider: "anthropic" | "groq";
  /** Small call: is this a real app, which domains. */
  resolve: Llm;
  /** The four section extractions. */
  extract: Llm;
  /** Run budget: 90 s on Anthropic (PRD), 240 s on Groq's free tier (TPM pacing needs the time). */
  budgetMs: number;
};

/**
 * Pick the provider. LLM_PROVIDER=anthropic|groq forces one; otherwise Anthropic when ANTHROPIC_API_KEY
 * is set (the PRD default), else Groq when GROQ_API_KEY is set. On Groq, resolve and extract use different
 * models so each has its own per-model rate limit.
 */
export async function getModels(): Promise<Models> {
  const forced = process.env.LLM_PROVIDER?.trim().toLowerCase();
  const provider = forced || (process.env.ANTHROPIC_API_KEY ? "anthropic" : process.env.GROQ_API_KEY ? "groq" : "");
  if (provider === "anthropic") {
    const llm = anthropicLlm();
    return { provider, resolve: llm, extract: llm, budgetMs: Number(process.env.RUN_BUDGET_MS) || 90_000 };
  }
  if (provider === "groq") {
    const { groqLlm, GROQ_RESOLVE_MODEL, GROQ_EXTRACT_MODEL } = await import("./groq");
    return {
      provider,
      resolve: groqLlm(process.env.GROQ_RESOLVE_MODEL || GROQ_RESOLVE_MODEL),
      extract: groqLlm(process.env.GROQ_MODEL || GROQ_EXTRACT_MODEL),
      budgetMs: Number(process.env.RUN_BUDGET_MS) || 240_000,
    };
  }
  throw new Error("no model provider configured: set ANTHROPIC_API_KEY or GROQ_API_KEY");
}
