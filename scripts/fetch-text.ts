// Dev helper: fetch URLs and save their visible text, the same way check-quotes sees them.
// Usage: pnpm tsx scripts/fetch-text.ts <outDir> <url>...
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fetchPage, htmlToText } from "../lib/text";

const [outDir, ...urls] = process.argv.slice(2);
if (!outDir || urls.length === 0) throw new Error("usage: fetch-text <outDir> <url>...");
mkdirSync(outDir, { recursive: true });
await Promise.all(
  urls.map(async (u) => {
    try {
      const { status, finalUrl, html } = await fetchPage(u);
      const name = u.replace(/^https?:\/\//, "").replace(/[^a-z0-9]+/gi, "_").slice(0, 120) + ".txt";
      const text = htmlToText(html);
      writeFileSync(join(outDir, name), `URL: ${u}\nFINAL: ${finalUrl}\nSTATUS: ${status}\n\n${text}`);
      console.log(`${status} ${text.length.toString().padStart(7)} ${name}`);
    } catch (e) {
      console.log(`ERR ${u} ${(e as Error).message}`);
    }
  }),
);
