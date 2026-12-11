"use client";
/**
 * Ordered-dither art (8x8 Bayer matrix). A brightness field is computed per low-resolution pixel and thresholded
 * against the matrix, so every pixel is either ink or transparent; the canvas is scaled up with hard edges.
 * The ink colour is the element's CSS `color` (text-art by default), so the art follows light and dark mode.
 * Decorative only: aria-hidden, nothing on the server, and static when the user prefers reduced motion.
 */
import { useEffect, useRef } from "react";

export type DitherVariant = "runway" | "orb" | "field" | "wave";

// Classic 8x8 Bayer threshold matrix (0..63).
const BAYER = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
].map((v) => (v + 0.5) / 64);

const clamp = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const fract = (x: number) => x - Math.floor(x);

/** Small deterministic hash: the same seed (an app slug) always draws the same field. */
export function seedOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

type Field = (u: number, v: number, t: number, aspect: number, seed: number) => number;

/** A runway seen from the approach: a glowing horizon, edge lights converging on it, centre dashes rushing past. */
const runway: Field = (u, v, t, aspect) => {
  const h = 0.46;
  const x = (u - 0.5) * aspect;
  if (v < h) {
    const sky = Math.pow(clamp(1 - (h - v) / h), 2.6) * 0.62;
    const dx = x, dy = (v - h) * 1.5;
    const sun = Math.exp(-(dx * dx + dy * dy) / 0.012) * 0.75;
    const bands = (fract(v * 18) < 0.5 ? 0.04 : 0) * clamp(1 - (h - v) * 3);
    return clamp(sky + sun + bands);
  }
  const z = (v - h) / (1 - h); // 0 at the horizon, 1 at the bottom edge
  const lat = x / (z + 0.015); // lateral position on the ground plane
  const depth = 1 / (z + 0.04) + t * 2.2; // distance along the runway, moving towards the viewer
  const haze = Math.pow(1 - z, 6) * 0.55;
  const a = Math.abs(lat);
  let b = 0.04 + haze;
  if (a < 0.62) b = 0.13 + haze * 0.7; // tarmac
  if (Math.abs(a - 0.62) < 0.012 / (z + 0.015)) b = 0.82; // edge lines, a constant width on screen
  if (a < 0.03 && fract(depth * 0.9) < 0.45) b = 0.9; // centre dashes
  if (Math.abs(a - 0.78) < 0.05 && fract(depth * 1.6) < 0.2) b = 1; // edge lights
  return clamp(b);
};

/** A lit sphere with faint orbit rings; the light slowly circles it. */
const orb: Field = (u, v, t, aspect) => {
  const x = (u - 0.5) * aspect, y = v - 0.5;
  const r = 0.34;
  const d2 = x * x + y * y;
  if (d2 < r * r) {
    const nz = Math.sqrt(r * r - d2) / r, nx = x / r, ny = y / r;
    const lx = Math.cos(t * 0.6) * 0.6, ly = -0.55, lz = 0.6;
    const l = Math.hypot(lx, ly, lz);
    const lambert = Math.max(0, (nx * lx + ny * ly + nz * lz) / l);
    return clamp(0.06 + lambert * 0.9 + Math.pow(1 - nz, 4) * 0.25);
  }
  const ring = Math.abs(Math.hypot(x, y * 3.2) - 0.48);
  return ring < 0.006 ? 0.7 : clamp(0.05 - Math.sqrt(d2) * 0.06);
};

/** Soft seeded interference bands: the per-app header art. */
const field: Field = (u, v, t, aspect, seed) => {
  const s = seed * 6.283;
  const x = u * aspect;
  const w =
    Math.sin(x * (3 + seed * 4) + s + t * 0.4) * 0.5 +
    Math.sin((x * 0.6 + v) * (5 + seed * 3) - s * 1.7 - t * 0.3) * 0.35 +
    Math.sin(Math.hypot(x - aspect * (0.3 + seed * 0.4), v - 0.5) * 9 - t * 0.8) * 0.3;
  return clamp(0.5 + w * 0.32 - (1 - u) * 0.35);
};

/** Travelling waves for "working" states. */
const wave: Field = (u, v, t, aspect) => {
  const x = u * aspect;
  const crest = 0.5 + Math.sin(x * 4 - t * 2.2) * 0.18 + Math.sin(x * 9 + t * 1.3) * 0.06;
  const dist = Math.abs(v - crest);
  return clamp(1 - dist * 3.2 + Math.sin(x * 2 + t) * 0.08);
};

const TONE = { art: "text-art", accent: "text-accent", quiet: "text-label-3" } as const;

const FIELDS: Record<DitherVariant, Field> = { runway, orb, field, wave };

export function Dither({
  variant,
  seed = "",
  cell = 3,
  animate = false,
  fps = 14,
  tone = "art",
  className = "",
}: {
  variant: DitherVariant;
  seed?: string;
  /** CSS pixels per dither pixel. */
  cell?: number;
  animate?: boolean;
  fps?: number;
  /** Ink colour: the foreground (default), the signal orange, or a quiet grey. */
  tone?: keyof typeof TONE;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const f = FIELDS[variant];
    const s = seedOf(seed || variant);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    let raf = 0, last = 0, w = 0, h = 0, img: ImageData | null = null, rgb: [number, number, number] = [0, 0, 0];
    const t0 = performance.now();

    const readColor = () => {
      const m = getComputedStyle(canvas).color.match(/[\d.]+/g);
      rgb = m ? [Number(m[0]), Number(m[1]), Number(m[2])] : [0, 0, 0];
    };
    const size = () => {
      const r = canvas.getBoundingClientRect();
      w = Math.max(1, Math.ceil(r.width / cell));
      h = Math.max(1, Math.ceil(r.height / cell));
      canvas.width = w;
      canvas.height = h;
      img = ctx.createImageData(w, h);
    };
    const draw = (t: number) => {
      if (!img) return;
      const d = img.data, aspect = w / h;
      for (let y = 0; y < h; y++) {
        const v = (y + 0.5) / h, row = (y & 7) << 3;
        for (let x = 0; x < w; x++) {
          const on = f((x + 0.5) / w, v, t, aspect, s) > BAYER[row + (x & 7)]!;
          const i = (y * w + x) << 2;
          d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; d[i + 3] = on ? 255 : 0;
        }
      }
      ctx.putImageData(img, 0, 0);
    };
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (document.hidden || now - last < 1000 / fps) return;
      last = now;
      draw((now - t0) / 1000);
    };
    const start = () => {
      cancelAnimationFrame(raf);
      if (animate && !reduce.matches) raf = requestAnimationFrame(loop);
      else draw(0.8);
    };
    const redraw = () => { readColor(); size(); start(); };

    redraw();
    const ro = new ResizeObserver(() => { size(); if (!animate || reduce.matches) draw(0.8); });
    ro.observe(canvas);
    dark.addEventListener("change", redraw);
    reduce.addEventListener("change", start);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      dark.removeEventListener("change", redraw);
      reduce.removeEventListener("change", start);
    };
  }, [variant, seed, cell, animate, fps, tone]);

  return <canvas ref={ref} aria-hidden className={`dither ${TONE[tone]} ${className}`} />;
}
