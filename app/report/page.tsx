import type { Metadata } from "next";
import { DocError, DocView } from "@/app/_components/DocView";
import { loadReportInput } from "@/lib/report/load";
import { buildVerificationReport } from "@/lib/report/verification";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Verification report · OAuth Runway" };

export default async function ReportPage() {
  try {
    return <DocView doc={buildVerificationReport(await loadReportInput())} />;
  } catch (e) {
    // Fail loudly: show every problem instead of a partial report.
    return <DocError title="Verification report unavailable" error={(e as Error).message} />;
  }
}
