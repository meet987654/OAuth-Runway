"use client";
import { useState } from "react";

/** Copies text (or the current page URL when `text` is omitted). */
export function CopyButton({ text, label, className = "" }: { text?: string; label: string; className?: string }) {
  const [done, setDone] = useState<"ok" | "fail" | null>(null);
  return (
    <button
      type="button"
      className={`rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-800 hover:bg-zinc-50 active:bg-zinc-100 ${className}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text ?? window.location.href);
          setDone("ok");
        } catch {
          setDone("fail");
        }
        setTimeout(() => setDone(null), 1800);
      }}
    >
      {done === "ok" ? "Copied ✓" : done === "fail" ? "Copy failed" : label}
    </button>
  );
}
