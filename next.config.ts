import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  // /guides/gmail.md and /guides/gmail/checklist.md are served by route handlers (a page and a route can't share a segment).
  async rewrites() {
    return [
      { source: "/guides/:slug.md", destination: "/api/guides/:slug/md" },
      { source: "/guides/:slug/checklist.md", destination: "/api/guides/:slug/checklist" },
    ];
  },
};

export default nextConfig;
