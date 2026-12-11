import Link from "next/link";
import { LogoMark } from "./Logo";

/** Site footer: what the agent does and doesn't do, in one line, plus the secondary pages. */
export function Footer() {
  return (
    <footer className="border-t border-hairline">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-4 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <div className="flex items-center gap-2.5">
          <LogoMark size={18} />
          <span className="text-caption text-label-2">Reads official pages only. Never logs in, never submits a form.</span>
        </div>
        <nav aria-label="Footer" className="flex items-center gap-5 font-mono text-caption text-label-2">
          <Link href="/" className="transition duration-150 ease-out hover:text-label">Library</Link>
          <Link href="/report" className="transition duration-150 ease-out hover:text-label">Report</Link>
          <Link href="/ops" className="transition duration-150 ease-out hover:text-label">Ops</Link>
          <a href="/api/health" className="transition duration-150 ease-out hover:text-label">Status</a>
        </nav>
      </div>
    </footer>
  );
}
