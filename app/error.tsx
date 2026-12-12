"use client";
import { CircleX } from "lucide-react";
import { Button, ButtonLink, Card, PAGE_TITLE, SkyBand } from "@/app/_components/ui";

/** Unexpected server error on a page: shows the raw message (no secrets reach it: errors are redacted upstream). */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main id="main" className="mx-auto max-w-[560px] px-4 py-16 sm:py-24">
      <Card className="overflow-hidden rounded-[24px] shadow-window">
        <SkyBand className="h-20 border-b border-separator" />
        <div className="px-6 py-7">
          <div className="flex items-center gap-2 text-red">
            <CircleX size={16} strokeWidth={1.5} aria-hidden />
            <h1 className={`${PAGE_TITLE} !text-[30px]`}>Something went wrong</h1>
          </div>
          <pre className="mt-3 whitespace-pre-wrap rounded-[8px] bg-fill px-3 py-2 font-mono text-caption text-label [overflow-wrap:anywhere]">{error.message || "Unknown error"}{error.digest ? `\n(digest ${error.digest})` : ""}</pre>
          <div className="mt-4 flex gap-2">
            <Button onClick={reset}>Try again</Button>
            <ButtonLink href="/">Library</ButtonLink>
          </div>
        </div>
      </Card>
    </main>
  );
}
