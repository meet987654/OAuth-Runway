import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isDone, parseWarmArgs, DEFAULT_APPS, warmSlug } from "@/lib/agent/warm";
import { extractChain } from "@/lib/agent/llm";
import { GROQ_EXTRACT_FALLBACK_MODEL, GROQ_EXTRACT_MODEL, QWEN_MODEL } from "@/lib/agent/groq";
import type { Guide } from "@/lib/schema";
import github from "@/data/guides/github.json";

const scripts = (JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> }).scripts;

describe("package.json scripts", () => {
  it("no script is a pre*/post* hook of another (pnpm would run it before or after that script)", () => {
    const names = Object.keys(scripts);
    const hooks = names.filter((n) => names.some((other) => n === `pre${other}` || n === `post${other}`));
    expect(hooks).toEqual([]);
  });

  it("warm runs scripts/warm.ts; generate runs only scripts/generate.ts; no pregenerate", () => {
    expect(scripts.warm).toBe("tsx scripts/warm.ts");
    expect(scripts.generate).toBe("tsx scripts/generate.ts");
    expect(scripts.pregenerate).toBeUndefined();
    expect(scripts.postgenerate).toBeUndefined();
  });
});

describe("warm planning", () => {
  it("defaults, positional apps, --only replaces the list, --force, numeric flags", () => {
    expect(parseWarmArgs([])).toMatchObject({ apps: DEFAULT_APPS, force: false, pauseMs: 90_000, maxWaitMs: 1_200_000, outDir: null });
    expect(parseWarmArgs(["Asana", "Trello", "--pause", "120"]).apps).toEqual(["Asana", "Trello"]);
    expect(parseWarmArgs(["Asana", "--only", "Calendly, Zoho CRM", "--force", "--out", "x"])).toMatchObject({ apps: ["Calendly", "Zoho CRM"], force: true, outDir: "x" });
    expect(warmSlug("Zoho CRM")).toBe("zoho-crm");
  });

  it("done = a stored guide that isn't partial and has no failed sections", () => {
    const g = github as unknown as Guide;
    expect(isDone(g)).toBe(true);
    expect(isDone(null)).toBe(false);
    expect(isDone({ ...g, partial: true })).toBe(false);
    expect(isDone({ ...g, sections_failed: [{ section: "scopes", reason: "model rate limit" }] } as Guide)).toBe(false);
  });
});

describe("extraction models", () => {
  it("default: gpt-oss-120b, then gpt-oss-20b as fallback; qwen is not in the default list", () => {
    const d = { primary: GROQ_EXTRACT_MODEL, fallback: GROQ_EXTRACT_FALLBACK_MODEL };
    const chain = extractChain({}, d);
    expect(chain).toEqual({ primary: "openai/gpt-oss-120b", fallback: "openai/gpt-oss-20b" });
    expect(Object.values(chain)).not.toContain(QWEN_MODEL);
    expect(JSON.stringify(chain)).not.toMatch(/qwen/);
  });

  it("qwen only behind the env opt-in; the fallback can be turned off", () => {
    const d = { primary: GROQ_EXTRACT_MODEL, fallback: GROQ_EXTRACT_FALLBACK_MODEL };
    expect(extractChain({ GROQ_EXTRACT_ALT_MODEL: QWEN_MODEL }, d)).toEqual({ primary: "openai/gpt-oss-120b", alt: QWEN_MODEL, fallback: "openai/gpt-oss-20b" });
    expect(extractChain({ GROQ_EXTRACT_ALT_MODEL: "none", GROQ_EXTRACT_FALLBACK_MODEL: "none" }, d)).toEqual({ primary: "openai/gpt-oss-120b" });
  });
});
