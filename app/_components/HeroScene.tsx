/**
 * The landing hero's landscape: a photo of rolling hills under misty mountains (public/hero/hills.webp, 2560px).
 *
 * Two layers so the product preview can sit between them, behind the hills: <SceneBack> is the whole photo;
 * <SceneFront> is the same photo masked to the green hills. Both use the photo's own pixel grid (1552 x 1013, the
 * source size) as their viewBox and the same slice alignment, so they line up exactly at any width. The mask edge is
 * a smooth curve through the crest traced from the photo's pixels, feathered slightly so it reads as a real horizon
 * rather than a cut-out. Decorative only.
 */
const W = 1552, H = 1013;
const VB = `0 0 ${W} ${H}`;
const ASPECT = "xMidYMax slice";
const SRC = "/hero/hills.webp";

/** The crest of the green hills, left to right, traced every 16px from the photo and smoothed. */
const CREST: [number, number][] = [
  [0, 785], [16, 785], [32, 783], [48, 781], [64, 779], [80, 776], [96, 773], [112, 769], [128, 766], [144, 762],
  [160, 757], [176, 752], [192, 746], [208, 740], [224, 734], [240, 727], [256, 721], [272, 714], [288, 707],
  [304, 700], [320, 694], [336, 688], [352, 682], [368, 677], [384, 672], [400, 667], [416, 664], [432, 661],
  [448, 660], [464, 662], [480, 663], [496, 664], [512, 665], [528, 666], [544, 668], [560, 670], [576, 673],
  [592, 676], [608, 688], [624, 700], [640, 708], [656, 713], [672, 715], [688, 714], [704, 715], [720, 721],
  [736, 728], [752, 729], [768, 719], [784, 708], [800, 705], [816, 700], [832, 695], [848, 690], [864, 684],
  [880, 678], [896, 672], [912, 667], [928, 662], [944, 657], [960, 653], [976, 651], [992, 649], [1008, 648],
  [1024, 651], [1040, 654], [1056, 647], [1072, 637], [1088, 637], [1104, 635], [1120, 634], [1136, 635],
  [1152, 637], [1168, 639], [1184, 641], [1200, 644], [1216, 648], [1232, 651], [1248, 655], [1264, 661],
  [1280, 669], [1296, 675], [1312, 679], [1328, 685], [1344, 689], [1360, 695], [1376, 699], [1392, 703],
  [1408, 709], [1424, 717], [1440, 723], [1456, 726], [1472, 728], [1488, 731], [1504, 735], [1520, 742],
  [1536, 747], [1552, 749],
];

/** A smooth path through the crest (Catmull-Rom as cubic Béziers), closed along the bottom. */
function crestPath(p: [number, number][]): string {
  let d = `M${p[0]![0]} ${p[0]![1]}`;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[Math.max(0, i - 1)]!, b = p[i]!, c = p[i + 1]!, e = p[Math.min(p.length - 1, i + 2)]!;
    const c1 = [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6];
    const c2 = [c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6];
    d += ` C${c1[0]!.toFixed(1)} ${c1[1]!.toFixed(1)} ${c2[0]!.toFixed(1)} ${c2[1]!.toFixed(1)} ${c[0]} ${c[1]}`;
  }
  return `${d} L${W} ${H} L0 ${H}Z`;
}
const LAND = crestPath(CREST);

const photo = <image href={SRC} x="0" y="0" width={W} height={H} preserveAspectRatio="none" />;

export function SceneBack({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox={VB} preserveAspectRatio={ASPECT} className={className}>
      {photo}
    </svg>
  );
}

export function SceneFront({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox={VB} preserveAspectRatio={ASPECT} className={className}>
      <defs>
        <filter id="hs-feather" x="-2%" y="-2%" width="104%" height="104%"><feGaussianBlur stdDeviation="1.2" /></filter>
        <mask id="hs-land" maskUnits="userSpaceOnUse" x="0" y="0" width={W} height={H}>
          <path d={LAND} fill="#fff" filter="url(#hs-feather)" />
        </mask>
      </defs>
      <g mask="url(#hs-land)">{photo}</g>
    </svg>
  );
}
