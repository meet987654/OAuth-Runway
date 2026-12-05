import type { Metadata } from "next";
import { DocError, DocView } from "@/app/_components/DocView";
import { buildOps } from "@/lib/report/ops";
import { loadOpsInput } from "@/lib/report/loadOps";
import { opsTiles } from "@/lib/report/tiles";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ops · OAuth Runway" };

export default async function OpsPage() {
  try {
    const input = await loadOpsInput();
    return <DocView doc={buildOps(input)} tiles={opsTiles(input)} />;
  } catch (e) {
    return <DocError title="Ops unavailable" error={(e as Error).message} />;
  }
}
