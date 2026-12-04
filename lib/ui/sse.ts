/** Client-side reader for POST /api/generate (text/event-stream). Shared by the live run screen and re-check. */
import type { FinalEvent } from "./result";

export type StepMsg = { step: string; status: "start" | "done" | "error" | "skip" | "info"; detail: string; ms?: number };

export async function streamRun(query: string, opts: { force?: boolean; signal?: AbortSignal; onStep: (s: StepMsg) => void }): Promise<FinalEvent> {
  const res = await fetch("/api/generate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query, ...(opts.force ? { force: true } : {}) }),
    signal: opts.signal,
  });
  if (!res.ok || !res.body) {
    const j = (await res.json().catch(() => null)) as { error?: string } | null;
    return { error: j?.error ?? `HTTP ${res.status}` };
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let final: FinalEvent | null = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const line = chunk.split("\n").find((l) => l.startsWith("data: "));
      if (!line) continue;
      const msg = JSON.parse(line.slice(6)) as StepMsg | FinalEvent;
      if ("step" in msg) opts.onStep(msg);
      else final = msg;
    }
  }
  return final ?? { error: "stream ended without a result" };
}
