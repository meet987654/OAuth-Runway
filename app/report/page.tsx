import type { Metadata } from "next";
import { DocError, DocView } from "@/app/_components/DocView";
import { loadReportSnapshot } from "@/lib/report/snapshot";
import { reportTiles } from "@/lib/report/tiles";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Verification report · OAuth Runway" };

/** Renders the committed report (docs/verification-report.json, same content as docs/VERIFICATION.md). */
export default async function ReportPage() {
  try {
    const doc = await loadReportSnapshot();
    return <DocView doc={doc} tiles={reportTiles(doc)} />;
  } catch (e) {
    // Fail loudly instead of showing a partial report.
    return <DocError title="Verification report unavailable" error={(e as Error).message} />;
  }
}
