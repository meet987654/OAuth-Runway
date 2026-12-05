import type { Metadata } from "next";
import { DocError, DocView } from "@/app/_components/DocView";
import { buildOps } from "@/lib/report/ops";
import { loadOpsInput } from "@/lib/report/loadOps";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ops · OAuth Runway" };

export default async function OpsPage() {
  try {
    return <DocView doc={buildOps(await loadOpsInput())} />;
  } catch (e) {
    return <DocError title="Ops unavailable" error={(e as Error).message} />;
  }
}
