/**
 * Generated guides + run traces. Postgres via Drizzle when DATABASE_URL is a postgres URL; SQLite (libsql file) otherwise.
 * Both store the guide and trace as JSON text so one row shape works in either dialect.
 * Nothing secret goes in here: traces hold step events, URLs, token counts and timings only.
 */
import { and, desc, eq, gt } from "drizzle-orm";
import { integer as sInt, sqliteTable, text as sText } from "drizzle-orm/sqlite-core";
import { bigint as pBig, integer as pInt, pgTable, text as pText } from "drizzle-orm/pg-core";
import type { Guide } from "../schema";

export type StepEvent = { step: string; status: "start" | "done" | "error" | "skip" | "info"; detail: string; ms?: number };

export type RunTrace = {
  id: string;
  query: string;
  query_key: string;
  app_key: string | null;
  status: "done" | "partial" | "not_found" | "error" | "failed";
  /** Why a run failed (redacted). */
  reason?: string;
  slug: string | null;
  steps: StepEvent[];
  urls: string[];
  tool_calls: { tool: string; input: string; ok: boolean; note: string; ms: number }[];
  tokens: { input: number; output: number; cache_read: number; by_model: Record<string, { input: number; output: number; calls: number }> };
  /** Every model HTTP attempt with its timing (waiting / request / response, provider queue and processing time). */
  llm_calls?: ({ step: string } & import("./llm").CallTiming)[];
  /** Support check counts: quotes checked against their claims, and those downgraded. */
  support_check?: { checked: number; downgraded: number; unchecked: number; items: { id: string; claim: string; quote: string; reason: string }[]; errors: string[] };
  ms: number;
  model: string;
  created_at: number;
};

export type SavedGuide = { slug: string; app_key: string; guide: Guide; created_at: number };

export interface Store {
  saveGuide(g: SavedGuide): Promise<void>;
  getGuide(slug: string): Promise<SavedGuide | null>;
  saveRun(r: RunTrace): Promise<void>;
  /** A finished guide for this normalised app name or query, newer than `since` (ms epoch). */
  findFresh(key: { app_key?: string; query_key?: string }, since: number): Promise<SavedGuide | null>;
  /** Most recent generated guides, newest first. */
  listGuides(limit: number): Promise<SavedGuide[]>;
}

// ---------------------------------------------------------------- tables

const sGuides = sqliteTable("guides", {
  slug: sText("slug").primaryKey(), app_key: sText("app_key").notNull(), json: sText("json").notNull(), created_at: sInt("created_at").notNull(),
});
const sRuns = sqliteTable("runs", {
  id: sText("id").primaryKey(), query: sText("query").notNull(), query_key: sText("query_key").notNull(), app_key: sText("app_key"),
  status: sText("status").notNull(), slug: sText("slug"), trace: sText("trace").notNull(), tokens: sInt("tokens").notNull(), ms: sInt("ms").notNull(), created_at: sInt("created_at").notNull(),
});
const pGuides = pgTable("guides", {
  slug: pText("slug").primaryKey(), app_key: pText("app_key").notNull(), json: pText("json").notNull(), created_at: pBig("created_at", { mode: "number" }).notNull(),
});
const pRuns = pgTable("runs", {
  id: pText("id").primaryKey(), query: pText("query").notNull(), query_key: pText("query_key").notNull(), app_key: pText("app_key"),
  status: pText("status").notNull(), slug: pText("slug"), trace: pText("trace").notNull(), tokens: pInt("tokens").notNull(), ms: pInt("ms").notNull(), created_at: pBig("created_at", { mode: "number" }).notNull(),
});

const DDL = (big: string) => [
  `CREATE TABLE IF NOT EXISTS guides (slug TEXT PRIMARY KEY, app_key TEXT NOT NULL, json TEXT NOT NULL, created_at ${big} NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS guides_app_key ON guides (app_key, created_at)`,
  `CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, query TEXT NOT NULL, query_key TEXT NOT NULL, app_key TEXT, status TEXT NOT NULL, slug TEXT, trace TEXT NOT NULL, tokens INTEGER NOT NULL, ms INTEGER NOT NULL, created_at ${big} NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS runs_query_key ON runs (query_key, created_at)`,
];

const runRow = (r: RunTrace) => ({
  id: r.id, query: r.query, query_key: r.query_key, app_key: r.app_key, status: r.status, slug: r.slug,
  trace: JSON.stringify(r), tokens: r.tokens.input + r.tokens.output, ms: r.ms, created_at: r.created_at,
});
const toSaved = (row: { slug: string; app_key: string; json: string; created_at: number }): SavedGuide => ({
  slug: row.slug, app_key: row.app_key, guide: JSON.parse(row.json) as Guide, created_at: Number(row.created_at),
});

// ---------------------------------------------------------------- implementations

async function sqliteStore(url: string): Promise<Store> {
  const { createClient } = await import("@libsql/client");
  const { drizzle } = await import("drizzle-orm/libsql");
  const client = createClient({ url });
  for (const sql of DDL("INTEGER")) await client.execute(sql);
  const db = drizzle(client);
  const store: Store = {
    async saveGuide(g) {
      const row = { slug: g.slug, app_key: g.app_key, json: JSON.stringify(g.guide), created_at: g.created_at };
      await db.insert(sGuides).values(row).onConflictDoUpdate({ target: sGuides.slug, set: row });
    },
    async getGuide(slug) {
      const [row] = await db.select().from(sGuides).where(eq(sGuides.slug, slug)).limit(1);
      return row ? toSaved(row) : null;
    },
    async listGuides(limit) {
      return (await db.select().from(sGuides).orderBy(desc(sGuides.created_at)).limit(limit)).map(toSaved);
    },
    async saveRun(r) {
      await db.insert(sRuns).values(runRow(r)).onConflictDoNothing();
    },
    async findFresh(key, since) {
      if (key.app_key) {
        const [row] = await db.select().from(sGuides).where(and(eq(sGuides.app_key, key.app_key), gt(sGuides.created_at, since))).orderBy(desc(sGuides.created_at)).limit(1);
        if (row) return toSaved(row);
      }
      if (key.query_key) {
        const [run] = await db.select({ slug: sRuns.slug }).from(sRuns)
          .where(and(eq(sRuns.query_key, key.query_key), eq(sRuns.status, "done"), gt(sRuns.created_at, since))).orderBy(desc(sRuns.created_at)).limit(1);
        if (run?.slug) {
          const g = await store.getGuide(run.slug);
          if (g && g.created_at > since) return g;
        }
      }
      return null;
    },
  };
  return store;
}

async function postgresStore(url: string): Promise<Store> {
  const { Pool } = (await import("pg")).default;
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const pool = new Pool({ connectionString: url, max: 3 });
  for (const sql of DDL("BIGINT")) await pool.query(sql);
  const db = drizzle(pool);
  const store: Store = {
    async saveGuide(g) {
      const row = { slug: g.slug, app_key: g.app_key, json: JSON.stringify(g.guide), created_at: g.created_at };
      await db.insert(pGuides).values(row).onConflictDoUpdate({ target: pGuides.slug, set: row });
    },
    async getGuide(slug) {
      const [row] = await db.select().from(pGuides).where(eq(pGuides.slug, slug)).limit(1);
      return row ? toSaved(row) : null;
    },
    async listGuides(limit) {
      return (await db.select().from(pGuides).orderBy(desc(pGuides.created_at)).limit(limit)).map(toSaved);
    },
    async saveRun(r) {
      await db.insert(pRuns).values(runRow(r)).onConflictDoNothing();
    },
    async findFresh(key, since) {
      if (key.app_key) {
        const [row] = await db.select().from(pGuides).where(and(eq(pGuides.app_key, key.app_key), gt(pGuides.created_at, since))).orderBy(desc(pGuides.created_at)).limit(1);
        if (row) return toSaved(row);
      }
      if (key.query_key) {
        const [run] = await db.select({ slug: pRuns.slug }).from(pRuns)
          .where(and(eq(pRuns.query_key, key.query_key), eq(pRuns.status, "done"), gt(pRuns.created_at, since))).orderBy(desc(pRuns.created_at)).limit(1);
        if (run?.slug) {
          const g = await store.getGuide(run.slug);
          if (g && g.created_at > since) return g;
        }
      }
      return null;
    },
  };
  return store;
}

/** In-memory store for tests. */
export function memoryStore(): Store & { guides: Map<string, SavedGuide>; runs: RunTrace[] } {
  const guides = new Map<string, SavedGuide>();
  const runs: RunTrace[] = [];
  return {
    guides, runs,
    async saveGuide(g) { guides.set(g.slug, structuredClone(g)); },
    async getGuide(slug) { return guides.get(slug) ?? null; },
    async listGuides(limit) { return [...guides.values()].sort((a, b) => b.created_at - a.created_at).slice(0, limit); },
    async saveRun(r) { runs.push(structuredClone(r)); },
    async findFresh(key, since) {
      const byApp = [...guides.values()].filter((g) => key.app_key && g.app_key === key.app_key && g.created_at > since).sort((a, b) => b.created_at - a.created_at)[0];
      if (byApp) return byApp;
      const run = runs.filter((r) => key.query_key && r.query_key === key.query_key && r.status === "done" && r.created_at > since && r.slug).at(-1);
      const g = run?.slug ? guides.get(run.slug) : undefined;
      return g && g.created_at > since ? g : null;
    },
  };
}

/** Open a store for a URL: postgres(ql):// -> Postgres, file:... -> SQLite. */
const isPg = (url: string) => /^postgres(ql)?:\/\//.test(url);
export const openStore = (url: string): Promise<Store> => (isPg(url) ? postgresStore(url) : sqliteStore(url));

let shared: Promise<Store> | null = null;
/** DATABASE_URL=postgres://... -> Postgres; file:... -> that SQLite file; unset -> SQLite file at data/runs.db. */
export function getStore(): Promise<Store> {
  if (!shared) {
    const url = process.env.DATABASE_URL?.trim();
    shared = openStore(url && (isPg(url) || url.startsWith("file:")) ? url : "file:data/runs.db");
    shared.catch(() => { shared = null; });
  }
  return shared;
}
