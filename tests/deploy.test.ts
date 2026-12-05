import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { clientIp } from "@/lib/agent/ratelimit";
import { docToMarkdown, type Doc } from "@/lib/report/doc";

describe("client IP for the per-IP rate limit", () => {
  const h = (xff?: string) => new Headers(xff === undefined ? {} : { "x-forwarded-for": xff });
  it("uses the entry the trusted proxy appended (right-most), not what the client sent", () => {
    expect(clientIp(h("8.8.8.8, 37.166.86.65"), 1)).toBe("37.166.86.65"); // client spoofed 8.8.8.8; Railway's edge appended the real one
    expect(clientIp(h("37.166.86.65"), 1)).toBe("37.166.86.65");
    expect(clientIp(h("1.1.1.1, 2.2.2.2, 3.3.3.3"), 2)).toBe("2.2.2.2"); // two trusted proxies
    expect(clientIp(h("2.2.2.2"), 3)).toBe("2.2.2.2");
  });
  it("ignores X-Real-IP sent by a client and falls back to one shared bucket without the header", () => {
    expect(clientIp(new Headers({ "x-real-ip": "9.9.9.9" }), 1)).toBe("unknown");
    expect(clientIp(h(""), 1)).toBe("unknown");
    expect(clientIp(h("5.5.5.5"), Number.NaN)).toBe("5.5.5.5");
  });
});

describe("health route", () => {
  it("200 with no secrets when the store answers; 503 without details when it doesn't", async () => {
    vi.resetModules();
    let fail = false;
    vi.doMock("@/lib/agent/store", () => ({ getStore: async () => ({ listGuides: async () => { if (fail) throw new Error("connect ECONNREFUSED postgres://user:pw@host/db"); return []; } }) }));
    const { GET } = await import("@/app/api/health/route");
    const ok = await GET();
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true, db: expect.stringMatching(/^(sqlite|postgres)$/), library: 6 });
    fail = true;
    const bad = await GET();
    expect(bad.status).toBe(503);
    const body = JSON.stringify(await bad.json());
    expect(body).not.toMatch(/postgres:\/\/|pw|ECONNREFUSED/);
    vi.doUnmock("@/lib/agent/store");
  });
});

describe("committed report snapshot", () => {
  it("/report's JSON is exactly docs/VERIFICATION.md", () => {
    const doc = JSON.parse(readFileSync("docs/verification-report.json", "utf8")) as Doc;
    expect(docToMarkdown(doc)).toBe(readFileSync("docs/VERIFICATION.md", "utf8").replace(/\r\n/g, "\n"));
  });
});

describe("deploy config", () => {
  it("the Railway file sets build, start and the health check, and holds no secret values", () => {
    const f = readFileSync(".railway/railway.ts", "utf8");
    expect(f).toMatch(/build: "pnpm build"/);
    expect(f).toMatch(/start: "pnpm start"/);
    expect(f).toMatch(/healthcheck: "\/api\/health"/);
    expect(f).toMatch(/GROQ_API_KEY: preserve\(\)/);
    expect(f).toMatch(/FIRECRAWL_API_KEY: preserve\(\)/);
    expect(f).not.toMatch(/gsk_|fc-[0-9a-f]{8}|sk-ant/);
  });
});
