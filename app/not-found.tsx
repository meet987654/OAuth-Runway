import { ButtonLink, Chip, PageTitle, SearchField, SkyBand } from "@/app/_components/ui";

/** 404 in the landing page's world: the sky, a serif headline, the same search. */
export default function NotFound() {
  return (
    <main id="main" className="mx-auto max-w-[1040px] px-4 py-10 sm:px-8 sm:py-16">
      <div className="overflow-hidden rounded-[24px] border border-hairline shadow-window">
        <SkyBand className="px-6 py-14 text-center sm:py-20">
          <div className="relative mx-auto flex max-w-[520px] flex-col items-center">
            <Chip>Error 404 · Off the runway</Chip>
            <PageTitle className="mt-5">Guide not found</PageTitle>
            <p className="mt-3 text-body text-label">There&apos;s no guide at this address. Look the app up, or open one from the library.</p>
            <div className="mt-7 w-full text-left"><SearchField size="lg" /></div>
            <div className="mt-4"><ButtonLink href="/">Open the library</ButtonLink></div>
          </div>
        </SkyBand>
      </div>
    </main>
  );
}
