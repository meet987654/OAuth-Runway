import { SearchX } from "lucide-react";
import { ButtonLink, Card, SearchField } from "@/app/_components/ui";

export default function NotFound() {
  return (
    <main id="main" className="mx-auto max-w-[480px] px-4 py-16 sm:py-24">
      <Card className="px-6 py-8 text-center">
        <SearchX size={28} strokeWidth={1.5} aria-hidden className="mx-auto text-label-2" />
        <h1 className="mt-3 text-h2 font-semibold text-label">Guide not found</h1>
        <p className="mt-1.5 text-body text-label-2">There&apos;s no guide at this address. Look the app up, or open one from the library.</p>
        <div className="mt-5 text-left"><SearchField /></div>
        <div className="mt-4"><ButtonLink href="/">Open the library</ButtonLink></div>
      </Card>
    </main>
  );
}
