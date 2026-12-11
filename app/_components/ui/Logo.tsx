/**
 * The mark: a runway in perspective drawn on a 7x7 pixel grid (edge lights converging on the horizon, centre
 * dashes), with the signal-orange "sun" pixel at the vanishing point. Plain SVG, so it renders without JS.
 */
const EDGES: [number, number][] = [
  [0, 6], [6, 6], [1, 5], [5, 5], [1, 4], [5, 4], [2, 3], [4, 3], [2, 2], [4, 2],
];
const DASHES: [number, number][] = [[3, 6], [3, 4], [3, 2]];

export function LogoMark({ size = 22, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="-1 -1 9 9" aria-hidden className={className} shapeRendering="crispEdges">
      <rect x="-1" y="-1" width="9" height="9" rx="1.6" className="fill-ink" />
      {EDGES.map(([x, y]) => <rect key={`e${x}${y}`} x={x} y={y} width="1" height="1" className="fill-on-ink" />)}
      {DASHES.map(([x, y]) => <rect key={`d${y}`} x={x} y={y} width="1" height="1" className="fill-on-ink" opacity="0.45" />)}
      <rect x="3" y="0" width="1" height="1" className="fill-accent" />
    </svg>
  );
}
