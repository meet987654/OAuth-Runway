/**
 * A library guide as an editorial campaign tile: a square of grainy green field, full bleed, with one aerial element
 * (a runway cut into the field, seen from above; its length is the grade, A short to D long, E short and closed),
 * one orange dot as the only warm accent, the app's name in large white sans, a few words of small serif text and
 * the white Runway mark in a corner. The layout turns from tile to tile (title top or bottom, mark in a different
 * corner), as a set of campaign cards does. Server-rendered; the whole tile links to the guide.
 */
import Link from "next/link";
import type { ResultState } from "@/lib/ui/view";
import { LogoMark } from "./ui";

type State = Exclude<ResultState, { kind: "not_found" }>;

/** Runway length, as a share of the tile's height, per grade. */
const LEN: Record<string, number> = { A: 34, B: 46, C: 58, D: 72, E: 30 };
const WORD: Record<string, string> = { A: "self-serve", B: "light gate", C: "review", D: "heavy review", E: "closed" };

/** Four layouts, as in the campaign set: where the title, the small text, the mark and the runway sit. */
const LAYOUTS = [
  { title: "left-6 top-6 sm:left-7 sm:top-7", text: "left-6 top-[44%] sm:left-7", mark: "bottom-6 right-6 sm:bottom-7 sm:right-7", runway: "left-[62%] top-[56%] rotate-[38deg]" },
  { title: "bottom-6 right-6 text-right sm:bottom-7 sm:right-7", text: "left-6 top-[36%] sm:left-7", mark: "right-6 top-6 sm:right-7 sm:top-7", runway: "left-[58%] top-[44%] rotate-[-30deg]" },
  { title: "left-1/2 top-[50%] -translate-x-1/2 -translate-y-1/2 text-center whitespace-nowrap", text: "left-6 top-6 sm:left-7 sm:top-7", mark: "bottom-6 right-6 sm:bottom-7 sm:right-7", runway: "left-[40%] top-[77%] rotate-[74deg]" },
  { title: "bottom-6 right-6 text-right sm:bottom-7 sm:right-7", text: "left-6 top-[42%] sm:left-7", mark: "left-6 top-6 sm:left-7 sm:top-7", runway: "left-[66%] top-[40%] rotate-[24deg]" },
] as const;

export function GuideTile({ slug, name, state, layout = 0 }: { slug: string; name: string; state: State; layout?: number }) {
  const r = state.kind === "grade" ? state.grade : null;
  const grade = r?.grade;
  const range = state.kind === "range" ? state.range : null;
  const len = grade ? LEN[grade]! : range ? LEN[range.max]! : 46;
  const sure = grade ? len : range ? LEN[range.min]! : 0;
  const label = grade ? `Grade ${grade}, ${WORD[grade]}.` : range ? `Grade ${range.min}–${range.max}.` : "Not graded.";
  const caption = r?.reason ?? (range ? range.label : state.kind === "not_graded" ? state.message : "");
  const short = name.replace(/ \(.*\)$/, "");
  const L = LAYOUTS[layout % LAYOUTS.length]!;

  return (
    <Link href={`/guides/${slug}`} className="group relative block aspect-square overflow-hidden rounded-[18px] bg-[#5b9d57] transition duration-300 ease-out hover:-translate-y-1">
      {/* The field: flat green, fine mown texture, grain, a soft light from above. */}
      <span aria-hidden className="absolute inset-0 bg-[url(/runway/field.webp)] bg-[length:260px] opacity-30 mix-blend-luminosity" />
      <span aria-hidden className="absolute inset-0 bg-[url(/runway/grain.webp)] bg-[length:200px] opacity-35 mix-blend-overlay" />
      <span aria-hidden className="absolute inset-0 bg-[radial-gradient(80%_60%_at_30%_10%,rgb(255_255_235/0.10),transparent_70%)]" />

      {/* The runway, cut into the field: its walls in deep green on one side, the asphalt floor, white paint. */}
      <span aria-hidden className={`absolute w-[15%] -translate-x-1/2 -translate-y-1/2 transition-transform duration-700 ease-out ${L.runway}`} style={{ height: `${len}%` }}>
        <span className="absolute inset-0 translate-x-[9%] translate-y-[2%] rounded-[2px] bg-[#245a2b] [filter:blur(1px)]" />
        <span className="absolute inset-0 overflow-hidden rounded-[2px] bg-[#3e423c] bg-[url(/runway/asphalt.webp)] bg-[length:140px] shadow-[inset_0_0_0_1.5px_rgb(160_160_150/0.7)]">
          {sure < len && <span className="absolute inset-x-0 top-0 bg-[#5b9d57]/80 shadow-[inset_0_0_0_1.5px_rgb(255_255_255/0.5)]" style={{ height: `${((len - sure) / len) * 100}%` }} />}
          {!grade && !range && <span className="absolute inset-0 bg-[#5b9d57]/70" />}
          <span className="absolute inset-x-[28%] bottom-[4%] h-[min(22px,9%)] bg-[repeating-linear-gradient(90deg,#e9e8e3_0_14%,transparent_14%_24%)] opacity-80" />
          <span className="absolute bottom-[16%] left-1/2 top-[5%] w-[2px] -translate-x-1/2 bg-[repeating-linear-gradient(180deg,#e9e8e3_0_9px,transparent_9px_20px)] opacity-70" />
          {grade === "E" && ["top-[16%]", "top-[50%]"].map((t) => (
            <span key={t} className={`absolute left-1/2 ${t} aspect-square h-[min(28px,26%)] -translate-x-1/2`}>
              <span className="absolute left-1/2 top-0 h-full w-[4px] -translate-x-1/2 rotate-45 bg-[#e3b52a]" />
              <span className="absolute left-1/2 top-0 h-full w-[4px] -translate-x-1/2 -rotate-45 bg-[#e3b52a]" />
            </span>
          ))}
        </span>
        {/* The one warm accent: an orange ball at the threshold, your agent, with its small shadow. */}
        <span className="absolute bottom-[-7%] left-1/2 h-[14px] w-[14px] -translate-x-[20%] rounded-full bg-[#1f4a22]/40 blur-[2px]" />
        <span className="absolute bottom-[-6%] left-1/2 h-[14px] w-[14px] -translate-x-1/2 rounded-full bg-[radial-gradient(circle_at_35%_30%,#ff8a55,#e8471c_60%,#b8320f)] transition-transform duration-700 ease-out group-hover:-translate-y-2" />
      </span>

      {/* Title. */}
      <span className={`absolute font-sans text-[clamp(30px,3.4vw,44px)] font-medium leading-[0.95] tracking-[-0.03em] text-white [text-shadow:0_1px_18px_rgb(20_60_20/0.25)] ${L.title}`}>{short}</span>

      {/* Small serif text. */}
      <span className={`absolute max-w-[21ch] font-serif text-[11.5px] leading-[1.3] text-white/90 ${L.text}`}>
        {label} {caption}
      </span>

      {/* The mark. */}
      <span className={`absolute flex items-center gap-1.5 text-[19px] font-medium leading-none tracking-[-0.035em] text-white ${L.mark}`}>
        <LogoMark white size={18} />
        runway
      </span>
    </Link>
  );
}
