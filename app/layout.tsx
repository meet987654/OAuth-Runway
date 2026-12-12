import type { Metadata, Viewport } from "next";
import { Hedvig_Letters_Serif, Instrument_Sans, JetBrains_Mono } from "next/font/google";
import { Footer, Toolbar } from "@/app/_components/ui";
import "./globals.css";

// Instrument Sans (Google Fonts, OFL): a crisp grotesque with real character at display sizes. JetBrains Mono for code and labels.
const sans = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument", display: "swap" });
// Hedvig Letters Serif (optical sizes 12–24): display headlines on the landing page.
const serif = Hedvig_Letters_Serif({ subsets: ["latin"], axes: ["opsz"], variable: "--font-hedvig", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains", display: "swap" });

export const metadata: Metadata = {
  title: "OAuth Runway",
  description: "How long until your agent's users can connect an app, and what blocks you.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f5f1" },
    { media: "(prefers-color-scheme: dark)", color: "#0c0b0a" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable} ${mono.variable}`}>
      <body className="bg-window">
        <a href="#main" className="sr-only z-50 rounded-[6px] bg-card px-3 py-2 text-body text-label shadow-pop focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
          Skip to content
        </a>
        {/* overflow-x: clip (not hidden) keeps sticky headers working while hidden popovers can't widen the page. */}
        <div className="flex min-h-screen flex-col overflow-x-clip">
          <Toolbar />
          <div className="flex-1">{children}</div>
          <Footer />
        </div>
      </body>
    </html>
  );
}
