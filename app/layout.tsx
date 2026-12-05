import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { Toolbar } from "@/app/_components/ui";
import "./globals.css";

// Fallback for the system stack (-apple-system / BlinkMacSystemFont come first); no Apple font files are bundled.
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: "OAuth Runway",
  description: "How long until your agent's users can connect an app, and what blocks you.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f5f7" },
    { media: "(prefers-color-scheme: dark)", color: "#1e1e1e" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body>
        <a href="#main" className="sr-only z-50 rounded-[6px] bg-card px-3 py-2 text-body text-label shadow-pop focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
          Skip to content
        </a>
        {/* The window: full-bleed on phones, a rounded macOS-style window from 768px up. */}
        <div className="mx-auto min-h-screen w-full max-w-[1200px] overflow-clip bg-window md:my-6 md:min-h-[calc(100vh-48px)] md:w-[calc(100%-48px)] md:rounded-[12px] md:border md:border-hairline md:shadow-window">
          <Toolbar />
          {children}
        </div>
      </body>
    </html>
  );
}
