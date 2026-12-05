"use client";
import { Check, Copy, Link as LinkIcon, Mail } from "lucide-react";
import { useState } from "react";
import { Button, ICON } from "./ui";

/** Copies text (or the current page URL when `text` is omitted). */
export function CopyButton({ text, label, icon = "copy", className = "" }: { text?: string; label: string; icon?: "copy" | "link" | "mail"; className?: string }) {
  const [done, setDone] = useState<"ok" | "fail" | null>(null);
  const Icon = done === "ok" ? Check : icon === "link" ? LinkIcon : icon === "mail" ? Mail : Copy;
  return (
    <Button
      className={className}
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
      <Icon {...ICON} className={done === "ok" ? "text-green" : undefined} />
      <span aria-live="polite">{done === "ok" ? "Copied" : done === "fail" ? "Copy failed" : label}</span>
    </Button>
  );
}
