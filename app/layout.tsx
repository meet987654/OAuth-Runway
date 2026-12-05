import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "OAuth Runway",
  description: "How long until your agent's users can connect an app, and what blocks you.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">
        {children}
        <footer className="mx-auto max-w-5xl border-t border-zinc-200 px-4 py-6 text-xs text-zinc-500 sm:px-6">
          <nav className="flex gap-4">
            <a href="/" className="hover:text-zinc-900">Home</a>
            <a href="/report" className="hover:text-zinc-900">Verification report</a>
            <a href="/ops" className="hover:text-zinc-900">Ops</a>
          </nav>
        </footer>
      </body>
    </html>
  );
}
