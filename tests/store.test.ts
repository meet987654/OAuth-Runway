import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openStore, type RunTrace } from "@/lib/agent/store";
import github from "@/data/guides/github.json";
import type { Guide } from "@/lib/schema";

describe("SQLite store (Drizzle + libsql)", () => {
  it("saves and reads guides and runs, and finds fresh guides by app or query", async () => {
    const dir = mkdtempSync(join(tmpdir(), "oauth-runway-"));
    const store = await openStore(`file:${join(dir, "t.db").replaceAll("\\", "/")}`);
    const guide = github as unknown as Guide;
    await store.saveGuide({ slug: "github", app_key: "github", guide, created_at: 1_000 });
    expect((await store.getGuide("github"))?.guide.app_name).toBe("GitHub");
    const run: RunTrace = { id: "r1", query: "GitHub", query_key: "github cloud", app_key: "github", status: "done", slug: "github", steps: [], urls: [], tool_calls: [], tokens: { input: 1, output: 2, cache_read: 0, by_model: {} }, ms: 5, model: "m", created_at: 1_000 };
    await store.saveRun(run);
    expect((await store.findFresh({ app_key: "github" }, 500))?.slug).toBe("github");
    expect((await store.findFresh({ query_key: "github cloud" }, 500))?.slug).toBe("github");
    expect(await store.findFresh({ app_key: "github" }, 2_000)).toBeNull();
  });
});
