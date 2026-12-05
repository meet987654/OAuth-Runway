/** Loads /ops inputs from the store (no API calls). */
import { loadQuota, type BusyLog } from "../agent/quota";
import { getStore } from "../agent/store";
import { libraryGuides } from "../guides";
import type { OpsInput } from "./ops";

export async function loadOpsInput(now = Date.now()): Promise<OpsInput> {
  const store = await getStore();
  const [runs, library, latest, busy, quota] = await Promise.all([
    store.listRuns(100_000), libraryGuides(), store.listGuides(10_000), store.getKv<BusyLog>("busy_log").catch(() => null), loadQuota(store),
  ]);
  const versions: OpsInput["versions"] = [];
  for (const g of latest) {
    for (const v of await store.listVersions(g.slug)) {
      const saved = await store.getGuide(g.slug, v.version);
      if (saved) versions.push({ slug: g.slug, version: v.version, guide: saved.guide });
    }
  }
  return { runs, libraryCount: library.length, versions, busy, quota, now };
}
