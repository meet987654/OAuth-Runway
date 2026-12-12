/**
 * The landing hero's landscape: a photo of rolling hills under misty mountains (public/hero/hills.webp), with a
 * runway drawn in code running from the viewer into the valley between the two big hills. The runway is the wait
 * before an agent's users can connect an app: the near end is the first connection, the far end is production.
 *
 * Two layers so the product preview can sit between them, as if behind the hills: <SceneBack> is the whole photo;
 * <SceneFront> is the same photo cut along the hill crest, plus the runway. Both use the photo's own pixel grid as
 * their viewBox and the same slice alignment, so they line up exactly at any size. Decorative only.
 */
const W = 1552, H = 1013;
const VB = `0 0 ${W} ${H}`;
const ASPECT = "xMidYMax slice";
const SRC = "/hero/hills.webp";

/** The crest of the green hills, traced from the photo's pixels (left to right), then closed along the bottom. */
const CREST: [number, number][] = [
  [0, 785], [32, 783], [64, 779], [96, 774], [128, 765], [160, 758], [192, 746], [224, 734], [256, 721], [288, 707],
  [320, 694], [352, 682], [384, 672], [416, 663], [448, 659], [480, 662], [512, 664], [544, 667], [576, 673],
  [608, 681], [624, 701], [656, 715], [688, 713], [720, 720], [752, 729], [768, 711], [800, 705], [832, 695],
  [864, 684], [896, 672], [928, 662], [960, 653], [992, 648], [1040, 646], [1072, 637], [1104, 634], [1136, 634],
  [1168, 639], [1200, 644], [1232, 652], [1264, 660], [1296, 674], [1328, 684], [1360, 694], [1392, 703],
  [1424, 717], [1456, 727], [1488, 730], [1520, 741], [1552, 751],
];
const LAND = `M${CREST.map(([x, y]) => `${x} ${y}`).join(" L")} L${W} ${H} L0 ${H}Z`;

type P = [number, number];
const bez = (t: number, a: P, b: P, c: P, d: P): P => {
  const u = 1 - t;
  return [
    u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0],
    u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1],
  ];
};

// The runway's centre line, near (below the bottom edge) to far (into the valley), and its half-width in perspective.
const C: [P, P, P, P] = [[700, 1080], [740, 900], [860, 800], [770, 716]];
const halfWidth = (t: number) => 1.5 + 200 * Math.pow(1 - t, 2.3);
// On a ground plane seen in perspective, width runs horizontally on screen, whatever the road's bend.
const at = (t: number, off: number): P => {
  const [x, y] = bez(t, ...C);
  return [x + off, y];
};
const f = (n: number) => n.toFixed(1);
const poly = (pts: P[]) => pts.map(([x, y]) => `${f(x)},${f(y)}`).join(" ");

/** A band along the runway between two parameter values and two lateral fractions of the half-width. */
function band(t0: number, t1: number, l0: number, l1: number, steps = 6): string {
  const left: P[] = [], right: P[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = t0 + ((t1 - t0) * i) / steps, w = halfWidth(t);
    left.push(at(t, w * l0));
    right.push(at(t, w * l1));
  }
  return poly([...left, ...right.reverse()]);
}

/** Steps along the runway that shrink with distance, so evenly spaced marks look evenly spaced on the ground. */
function marks(from: number, to: number, base: number): { t: number; len: number }[] {
  const out: { t: number; len: number }[] = [];
  for (let t = from; t < to; ) {
    const len = base * Math.pow(halfWidth(t) / halfWidth(0), 0.75) + 0.0025;
    out.push({ t, len });
    t += len * 2.1;
  }
  return out;
}

const SURFACE = band(0, 1, -1, 1, 90);
const EDGE_L = band(0, 1, -0.97, -0.94, 90);
const EDGE_R = band(0, 1, 0.94, 0.97, 90);
const DASHES = marks(0.2, 0.985, 0.05).map((m) => band(m.t, Math.min(m.t + m.len, 0.995), -0.025, 0.025, 3));
const THRESHOLD = Array.from({ length: 8 }, (_, i) => {
  const l0 = -0.86 + i * 0.22 + (i >= 4 ? 0.06 : 0);
  return band(0.1, 0.16, l0, l0 + 0.13, 4);
});
const LIGHTS = marks(0.06, 0.98, 0.07).flatMap(({ t }) => {
  const w = halfWidth(t), r = Math.max(1.1, w * 0.022);
  return [at(t, -w * 1.1), at(t, w * 1.1)].map(([x, y]) => ({ x, y, r }));
});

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
        <clipPath id="rs-land"><path d={LAND} /></clipPath>
        <linearGradient id="rs-road" gradientUnits="userSpaceOnUse" x1="0" y1="716" x2="0" y2={H}>
          <stop offset="0" stopColor="#a9b29b" />
          <stop offset="1" stopColor="#4f5452" />
        </linearGradient>
        <filter id="rs-glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="2.2" /></filter>
        <filter id="rs-shadow" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="3" /></filter>
      </defs>
      <g clipPath="url(#rs-land)">
        {photo}
        {/* The runway, sitting in the grass: a soft shadow first, then the surface, paint and lights. */}
        <polygon points={SURFACE} fill="#1f3a10" opacity="0.35" filter="url(#rs-shadow)" />
        <polygon points={SURFACE} fill="url(#rs-road)" />
        <g fill="#fbfaf5">
          <polygon points={EDGE_L} />
          <polygon points={EDGE_R} />
          {DASHES.map((d, i) => <polygon key={i} points={d} />)}
          {THRESHOLD.map((d, i) => <polygon key={i} points={d} opacity="0.92" />)}
        </g>
        <g fill="#ff5a1f">
          <g filter="url(#rs-glow)" opacity="0.8">{LIGHTS.map((l, i) => <circle key={i} cx={f(l.x)} cy={f(l.y)} r={f(l.r * 2.2)} />)}</g>
          {LIGHTS.map((l, i) => <circle key={i} cx={f(l.x)} cy={f(l.y)} r={f(l.r)} />)}
        </g>
      </g>
    </svg>
  );
}
