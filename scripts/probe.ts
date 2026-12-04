/** Dev helper: pnpm tsx scripts/probe.ts oauth.pipedrive.com  -> runs probe_oauth live (no LLM, no keys). */
import { Budget, Toolbox } from "../lib/agent/tools";
import { safeFetch } from "../lib/agent/net";
const tb = new Toolbox(new Budget());
for (const target of process.argv.slice(2)) console.log(JSON.stringify(await tb.probeOAuth(target), null, 2));
for (const u of ["http://169.254.169.254/latest/meta-data/", "http://localhost:3000/"]) {
  await safeFetch(u).then(() => console.log("FETCHED (bad):", u), (e: Error) => console.log("refused:", u, "->", e.message));
}
