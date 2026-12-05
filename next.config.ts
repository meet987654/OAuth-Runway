import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  // /report reads these at request time; include them in the server bundle when deployed.
  outputFileTracingIncludes: { "/report": ["./docs/verification-sample.csv", "./docs/CORRECTIONS.md"] },
  // /guides/gmail.md and /guides/gmail/checklist.md are served by route handlers (a page and a route can't share a segment).
  async rewrites() {
    return [
      { source: "/guides/:slug.md", destination: "/api/guides/:slug/md" },
      { source: "/guides/:slug/checklist.md", destination: "/api/guides/:slug/checklist" },
    ];
  },
};

export default nextConfig;
