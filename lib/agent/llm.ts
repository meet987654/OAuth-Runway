import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";

export type Effort = "low" | "medium" | "high";

/** The two calls the pipeline makes. Tests pass a fake; production uses `anthropicLlm`. */
export interface Llm {
  model: string;
  turn(p: {
    system: string;
    messages: Anthropic.Beta.BetaMessageParam[];
    tools: Anthropic.Beta.BetaTool[];
    effort: Effort;
    maxTokens: number;
    timeoutMs: number;
  }): Promise<Anthropic.Beta.BetaMessage>;
  parse<T>(p: {
    system: string;
    messages: Anthropic.Beta.BetaMessageParam[];
    schema: z.ZodType<T>;
    effort: Effort;
    maxTokens: number;
    timeoutMs: number;
  }): Promise<{ parsed: T | null; message: Anthropic.Beta.BetaMessage }>;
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
  const check = (m: Anthropic.Beta.BetaMessage) => {
    if (m.stop_reason === "refusal") throw new RefusalError(m.stop_details?.category);
    return m;
  };
  return {
    model,
    async turn(p) {
      const m = await client.beta.messages.create(
        {
          ...fallback,
          model,
          max_tokens: p.maxTokens,
          // Automatic caching: the growing tool-loop history is re-read from cache each turn.
          cache_control: { type: "ephemeral" },
          system: p.system,
          tools: p.tools,
          messages: p.messages,
          output_config: { effort: p.effort },
        },
        { timeout: p.timeoutMs },
      );
      return check(m);
    },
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
      check(m);
      return { parsed: (m.parsed_output ?? null) as never, message: m };
    },
  };
}

/**
 * Pick the model provider. LLM_PROVIDER=anthropic|groq forces one; otherwise Anthropic when
 * ANTHROPIC_API_KEY is set (the PRD default), else Groq when GROQ_API_KEY is set.
 */
export async function getLlm(): Promise<Llm> {
  const forced = process.env.LLM_PROVIDER?.trim().toLowerCase();
  const provider = forced || (process.env.ANTHROPIC_API_KEY ? "anthropic" : process.env.GROQ_API_KEY ? "groq" : "");
  if (provider === "anthropic") return anthropicLlm();
  if (provider === "groq") return (await import("./groq")).groqLlm();
  throw new Error("no model provider configured: set ANTHROPIC_API_KEY or GROQ_API_KEY");
}
