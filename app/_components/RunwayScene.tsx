/**
 * The landing hero's landscape, drawn in code: sky, hazy mountains, rolling hills and a runway that runs from the
 * viewer up over the hills to the horizon. The runway is the wait before an agent's users can connect an app: the
 * near end is the first connection, the far end is production. Colours are --scene-* tokens (day in light mode,
 * dusk in dark mode). Server-rendered, decorative only.
 *
 * Two layers so the product preview can sit between them: <SceneBack> (sky, clouds, mountains) and <SceneFront>
 * (hills, runway). Both share one viewBox and the same slice alignment, so they line up at any size.
 */
const VB = "0 0 1440 900";
const ASPECT = "xMidYMax slice";

type P = [number, number];
const bez = (t: number, a: P, b: P, c: P, d: P): P => {
  const u = 1 - t;
  return [
    u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0],
    u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1],
  ];
};

// The runway's centre line, near (bottom) to far (on the crest), and its half-width in perspective.
const C: [P, P, P, P] = [[660, 960], [690, 830], [930, 800], [880, 676]];
const halfWidth = (t: number) => 2 + 190 * Math.pow(1 - t, 2.2);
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
const DASHES = marks(0.17, 0.985, 0.05).map((m) => band(m.t, Math.min(m.t + m.len, 0.995), -0.025, 0.025, 3));
const THRESHOLD = Array.from({ length: 8 }, (_, i) => {
  const l0 = -0.86 + i * 0.22 + (i >= 4 ? 0.06 : 0);
  return band(0.035, 0.1, l0, l0 + 0.13, 4);
});
const LIGHTS = marks(0.02, 0.98, 0.07).flatMap(({ t }) => {
  const w = halfWidth(t), r = Math.max(1.1, w * 0.022);
  return [at(t, -w * 1.1), at(t, w * 1.1)].map(([x, y]) => ({ x, y, r }));
});

const stop = (o: string, v: string) => <stop offset={o} style={{ stopColor: `var(${v})` }} />;

export function SceneBack({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox={VB} preserveAspectRatio={ASPECT} className={className}>
      <defs>
        <linearGradient id="rs-sky" x1="0" y1="0" x2="0" y2="1">
          {stop("0", "--scene-sky-1")}
          {stop("0.45", "--scene-sky-2")}
          {stop("0.7", "--scene-sky-3")}
        </linearGradient>
        <linearGradient id="rs-mtn" x1="0" y1="0" x2="0" y2="1">
          {stop("0", "--scene-mtn-1")}
          {stop("1", "--scene-mtn-2")}
        </linearGradient>
        <radialGradient id="rs-sun" cx="0.58" cy="0.66" r="0.4">
          <stop offset="0" style={{ stopColor: "var(--scene-sun)", stopOpacity: 0.55 }} />
          <stop offset="1" style={{ stopColor: "var(--scene-sun)", stopOpacity: 0 }} />
        </radialGradient>
        <filter id="rs-soft" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="18" /></filter>
        <filter id="rs-haze" x="-5%" y="-20%" width="110%" height="140%"><feGaussianBlur stdDeviation="1.4" /></filter>
      </defs>
      <rect width="1440" height="900" fill="url(#rs-sky)" />
      <rect width="1440" height="900" fill="url(#rs-sun)" />
      <g filter="url(#rs-soft)" style={{ fill: "var(--scene-cloud)" }} opacity="0.75">
        <ellipse cx="250" cy="200" rx="190" ry="26" />
        <ellipse cx="1180" cy="150" rx="230" ry="22" />
        <ellipse cx="980" cy="300" rx="140" ry="16" />
      </g>
      <g filter="url(#rs-haze)">
        <path d="M0 470 L70 405 L118 430 L190 352 L262 418 L318 444 L382 470 L460 520 L560 600 L560 760 L0 760Z" fill="url(#rs-mtn)" opacity="0.55" />
        <path d="M0 520 L96 468 L170 492 L250 455 L330 500 L430 540 L600 640 L600 760 L0 760Z" fill="url(#rs-mtn)" opacity="0.8" />
        <path d="M940 560 L1060 498 L1140 470 L1200 432 L1262 458 L1330 418 L1390 446 L1440 430 L1440 760 L940 760Z" fill="url(#rs-mtn)" opacity="0.55" />
        <path d="M1020 580 L1120 530 L1210 512 L1300 486 L1380 510 L1440 498 L1440 760 L1020 760Z" fill="url(#rs-mtn)" opacity="0.8" />
      </g>
    </svg>
  );
}

export function SceneFront({ className = "" }: { className?: string }) {
  const hill = (id: string, a: string, b: string) => (
    <linearGradient id={id} x1="0" y1="0" x2="0.15" y2="1">
      {stop("0", a)}
      {stop("1", b)}
    </linearGradient>
  );
  return (
    <svg aria-hidden viewBox={VB} preserveAspectRatio={ASPECT} className={className}>
      <defs>
        {hill("rs-h1", "--scene-h1-1", "--scene-h1-2")}
        {hill("rs-h2", "--scene-h2-1", "--scene-h2-2")}
        {hill("rs-h3", "--scene-h3-1", "--scene-h3-2")}
        {hill("rs-h4", "--scene-h4-1", "--scene-h4-2")}
        <linearGradient id="rs-road" gradientUnits="userSpaceOnUse" x1="0" y1="668" x2="0" y2="900">
          {stop("0", "--scene-road-far")}
          {stop("1", "--scene-road-near")}
        </linearGradient>
        <radialGradient id="rs-crest" cx="0.5" cy="0" r="0.7">
          <stop offset="0" style={{ stopColor: "var(--scene-crest)", stopOpacity: 0.5 }} />
          <stop offset="1" style={{ stopColor: "var(--scene-crest)", stopOpacity: 0 }} />
        </radialGradient>
        <filter id="rs-glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="2.2" /></filter>
        <clipPath id="rs-land"><path d="M0 660 C200 620 360 580 560 608 C760 636 900 560 1100 580 C1260 595 1360 620 1440 612 L1440 900 L0 900Z" /></clipPath>
        <filter id="rs-grain">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch" />
          <feColorMatrix values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0.55 0" />
        </filter>
      </defs>
      <path d="M0 660 C200 620 360 580 560 608 C760 636 900 560 1100 580 C1260 595 1360 620 1440 612 L1440 900 L0 900Z" fill="url(#rs-h1)" />
      <path d="M0 728 C180 660 420 640 620 688 C800 732 960 638 1160 648 C1310 656 1400 690 1440 700 L1440 900 L0 900Z" fill="url(#rs-h2)" />
      <ellipse cx="1000" cy="660" rx="300" ry="70" fill="url(#rs-crest)" />
      <path d="M0 820 C220 754 420 762 600 818 C760 866 1000 784 1200 766 C1330 754 1400 780 1440 790 L1440 900 L0 900Z" fill="url(#rs-h3)" />
      <ellipse cx="320" cy="780" rx="320" ry="60" fill="url(#rs-crest)" />
      <path d="M0 882 C300 826 500 862 720 898 C900 906 1200 846 1440 866 L1440 900 L0 900Z" fill="url(#rs-h4)" />

      {/* The runway */}
      <polygon points={SURFACE} fill="url(#rs-road)" />
      <g style={{ fill: "var(--scene-paint)" }}>
        <polygon points={EDGE_L} />
        <polygon points={EDGE_R} />
        {DASHES.map((d, i) => <polygon key={i} points={d} />)}
        {THRESHOLD.map((d, i) => <polygon key={i} points={d} opacity="0.92" />)}
      </g>
      <g style={{ fill: "var(--scene-light)" }}>
        <g filter="url(#rs-glow)" opacity="0.8">{LIGHTS.map((l, i) => <circle key={i} cx={f(l.x)} cy={f(l.y)} r={f(l.r * 2.2)} />)}</g>
        {LIGHTS.map((l, i) => <circle key={i} cx={f(l.x)} cy={f(l.y)} r={f(l.r)} />)}
      </g>

      <rect width="1440" height="900" filter="url(#rs-grain)" clipPath="url(#rs-land)" opacity="0.16" style={{ mixBlendMode: "overlay" }} />
    </svg>
  );
}
