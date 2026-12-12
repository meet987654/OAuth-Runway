"use client";
/**
 * An app's real logo on a white tile. Library apps use the official icon saved in public/logos (crisp at any size);
 * any other app uses its site's favicon by domain. If there is none, a DiceBear "glyphs" mark seeded by the slug
 * stands in, so the same app always gets the same mark and a bare letter never shows.
 */
import { useEffect, useRef, useState } from "react";

const LOCAL: Record<string, string> = {
  github: "/logos/github.svg",
  gmail: "/logos/gmail.png",
  linkedin: "/logos/linkedin.svg",
  "microsoft-outlook": "/logos/microsoft-outlook.png",
  notion: "/logos/notion.png",
  slack: "/logos/slack.png",
};

const host = (url?: string) => {
  try {
    return url ? new URL(url).hostname : "";
  } catch {
    return "";
  }
};

export const glyphUrl = (seed: string) => `https://api.dicebear.com/11.x/glyphs/svg?seed=${encodeURIComponent(seed)}`;

function sourceFor(slug: string, homepage?: string): string {
  const local = LOCAL[slug] ?? LOCAL[slug.replace(/-v\d+$/, "")];
  if (local) return local;
  const h = host(homepage);
  return h ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(h)}&sz=128` : glyphUrl(slug);
}

export function AppLogo({ slug, homepage, size = 20, className = "" }: { slug: string; homepage?: string; size?: number; className?: string }) {
  const [src, setSrc] = useState(() => sourceFor(slug, homepage));
  const ref = useRef<HTMLImageElement>(null);
  const fallback = () => setSrc((s) => (s === glyphUrl(slug) ? s : glyphUrl(slug)));

  // An image that failed before hydration never fires onError for React: check it once mounted.
  useEffect(() => {
    const img = ref.current;
    if (img?.complete && img.naturalWidth === 0) fallback();
  });

  const glyph = src.startsWith("https://api.dicebear.com");
  const pad = glyph ? 0 : Math.round(size * 0.14);
  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden bg-white ring-1 ring-hairline ${className}`}
      style={{ width: size, height: size, borderRadius: Math.max(4, Math.round(size * 0.24)), padding: pad }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- remote favicons and SVGs; next/image adds nothing here */}
      <img
        ref={ref}
        src={src}
        alt=""
        width={size - pad * 2}
        height={size - pad * 2}
        loading="lazy"
        decoding="async"
        className="h-full w-full object-contain"
        onError={fallback}
        // Google answers an unknown domain with a 16px globe: treat that as "no logo".
        onLoad={(e) => { if (src.includes("s2/favicons") && e.currentTarget.naturalWidth <= 16) fallback(); }}
      />
    </span>
  );
}

/** A person's avatar: DiceBear "lorelei", seeded by name, so it is stable and needs no upload. */
export function Avatar({ seed, size = 28, className = "" }: { seed: string; size?: number; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a remote SVG avatar
    <img
      src={`https://api.dicebear.com/11.x/lorelei/svg?seed=${encodeURIComponent(seed)}`}
      alt=""
      aria-hidden
      width={size}
      height={size}
      className={`shrink-0 rounded-full bg-fill-2 ring-1 ring-hairline ${className}`}
    />
  );
}
