import { ButtonLink, Dither, SearchField } from "@/app/_components/ui";

export default function NotFound() {
  return (
    <main id="main" className="mx-auto grid max-w-[960px] items-center gap-10 px-4 py-16 sm:px-8 sm:py-24 md:grid-cols-[1fr_1.1fr]">
      <div className="ticks mx-auto aspect-square w-full max-w-[340px] p-2">
        <div className="relative h-full overflow-hidden rounded-[16px] border border-hairline bg-card shadow-card">
          <Dither variant="orb" animate cell={3} className="absolute inset-0" />
          <span className="eyebrow absolute left-3 top-3 rounded-[6px] bg-card/85 px-2 py-1 backdrop-blur">Err. 404</span>
        </div>
      </div>
      <div>
        <div className="eyebrow">Off the runway</div>
        <h1 className="mt-2 text-h1 font-semibold text-label">Guide not found</h1>
        <p className="mt-2 text-body text-label-2">There&apos;s no guide at this address. Look the app up, or open one from the library.</p>
        <div className="mt-6"><SearchField /></div>
        <div className="mt-4"><ButtonLink href="/">Open the library</ButtonLink></div>
      </div>
    </main>
  );
}
