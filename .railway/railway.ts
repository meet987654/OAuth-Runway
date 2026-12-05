/**
 * Railway Infrastructure as Code for OAuth Runway (railway.json is deprecated and new services can't use it).
 * Apply with the Railway CLI: `railway login && railway link`, then `railway config plan`, then `railway config apply`.
 * Set GROQ_API_KEY and FIRECRAWL_API_KEY in the Railway dashboard first: preserve() keeps the value set there,
 * so no secret is ever written in this file. Variable names: see docs/DEPLOY.md.
 *
 * Store: Railway Postgres (default; managed backups, no volume downtime on redeploy).
 * SQLite on a volume also works (see docs/DEPLOY.md): swap `db` for the commented volume below.
 */
import { defineRailway, github, postgres, preserve, project, service } from "railway/iac";
// import { volume } from "railway/iac";

export default defineRailway(() => {
  const db = postgres("postgres");
  // const data = volume("runway-data", { sizeMB: 1024 });

  const web = service("web", {
    source: github("meet987654/OAuth-Runway", { branch: "main" }),
    build: "pnpm build",
    start: "pnpm start", // next start listens on $PORT
    healthcheck: "/api/health",
    healthcheckTimeout: 60,
    replicas: 1, // the per-IP rate limit is in memory, per instance
    // volumeMounts: { "/data": data },
    env: {
      DATABASE_URL: db.env.DATABASE_URL, // SQLite instead: "file:/data/runs.db"
      LLM_PROVIDER: "groq",
      GROQ_API_KEY: preserve(),
      FIRECRAWL_API_KEY: preserve(),
      GROQ_MODEL: "openai/gpt-oss-120b",
      GROQ_RESOLVE_MODEL: "openai/gpt-oss-20b",
      GROQ_EXTRACT_FALLBACK_MODEL: "openai/gpt-oss-20b",
      GROQ_TPM_LIMIT: "8000",
      RUN_BUDGET_MS: "240000",
      TRUSTED_PROXY_HOPS: "1", // Railway's edge appends the client IP to X-Forwarded-For
    },
  });

  return project("oauth-runway", { resources: [db, web] });
});
