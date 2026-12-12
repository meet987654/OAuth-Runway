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

/** Brightness 0..1 at (u, v) in 0..1. `aspect` is width / height; `px` is one dither pixel in v units. */
type Field = (u: number, v: number, t: number, aspect: number, seed: number, px: number) => number;

const smooth = (e0: number, e1: number, x: number) => {
  const k = clamp((x - e0) / (e1 - e0));
  return k * k * (3 - 2 * k);
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/*
 * The runway: the wait before takeoff. Seen from the threshold at dusk, the runway runs to the horizon where the
 * sun sits; markings and edge lights roll towards the viewer. All tones are continuous (soft edges, haze, gradients)
 * so the Bayer matrix renders them as real halftone rather than hard blobs.
 */
const RW = { h: 0.42, w: 0.55, speed: 1.4, light: 0.9 } as const;
const ground = (v: number) => (v - RW.h) / (1 - RW.h); // 0 at the horizon, 1 at the bottom edge

const runway: Field = (u, v, t, aspect, _s, px) => {
  const x = (u - 0.5) * aspect;
  if (v < RW.h) {
    const up = (RW.h - v) / RW.h; // 0 at the horizon, 1 at the top
    const sky = 0.95 - 0.4 * Math.pow(up, 0.85);
    const glow = Math.exp(-(x * x) / 0.25 - (up * up) / 0.03) * 0.3;
    const c = Math.sin(x * 2.6 + up * 16 + t * 0.12) * Math.sin(x * 1.1 - t * 0.08 + up * 6);
    const streaks = smooth(0.35, 0.95, c) * 0.14 * smooth(0.12, 0.3, up) * (1 - smooth(0.75, 1, up));
    return clamp(sky + glow - streaks);
  }
  const z = ground(v), zz = z + 0.02;
  const lat = x / zz, a = Math.abs(lat);
  const depth = 1 / zz + t * RW.speed;
  const haze = 1 - smooth(0, 0.4, z);
  const lw = (1.1 * px) / zz; // about one dither pixel, at any distance
  // Fields either side: soft, uneven light so flat areas never show as a regular dot lattice.
  const field = 0.2 + 0.09 * Math.sin(lat * 0.9 + Math.sin(depth * 0.5) * 0.8) + 0.05 * Math.sin(depth * 1.7 + lat * 0.4);
  const asphalt = 0.015 + 0.05 * (1 - smooth(0.2, 1, z)) + 0.03 * Math.sin(lat * 3.1 + depth * 0.3);
  const inside = 1 - smooth(RW.w - lw, RW.w + lw, a);
  let b = mix(field, asphalt, inside);
  // Edge stripes.
  b = Math.max(b, Math.exp(-(((a - (RW.w - 0.05)) / lw) ** 2)) * 0.95);
  // Centre-line dashes.
  const cw = Math.max(lw * 1.2, 0.018);
  const dash = smooth(0.0, 0.05, fract(depth * 0.7)) * (1 - smooth(0.4, 0.45, fract(depth * 0.7)));
  b = Math.max(b, (1 - smooth(cw * 0.6, cw * 1.5, a)) * dash * 0.95);
  // Touchdown-zone bars: three a side, every so often.
  const tz = smooth(0, 0.02, fract(depth * 0.22)) * (1 - smooth(0.07, 0.09, fract(depth * 0.22)));
  const bars = a > 0.16 && a < 0.44 ? 1 - smooth(0.45, 0.6, fract((a - 0.16) * 10.7)) : 0;
  b = Math.max(b, tz * bars * 0.9);
  return clamp(mix(b, 0.9, haze * 0.85));
};

/** Signal-orange parts of the runway: the sun on the horizon and the edge lights. */
const runwayLights: Field = (u, v, t, aspect, _s, px) => {
  const x = (u - 0.5) * aspect;
  // The sun, half set behind the far end of the runway.
  const r = 0.085, dy = v - RW.h;
  let o = 0;
  if (dy < 0) {
    const d = Math.hypot(x, dy) / r;
    o = (1 - smooth(0.92, 1.04, d)) * mix(1, 0.55, clamp(-dy / r));
  }
  if (v <= RW.h) return o;
  // Edge lights: the nearest light on this side, at its own distance.
  const base = 1 / (ground(v) + 0.02);
  const k = Math.round((base + t * RW.speed) * RW.light - 0.5) + 0.5;
  const lb = k / RW.light - t * RW.speed;
  if (lb <= 1) return o;
  const zl = 1 / lb - 0.02;
  if (zl < 0 || zl > 1) return o;
  const vl = RW.h + zl * (1 - RW.h);
  const xl = Math.sign(x || 1) * (RW.w + 0.07) * (zl + 0.02);
  const rs = Math.max(px * 1.1, 0.004 + 0.016 * zl);
  const g = Math.exp(-(((x - xl) ** 2 + (v - vl) ** 2) / (rs * rs)));
  return Math.max(o, g * smooth(0.02, 0.12, zl) * 1.1);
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

/** ink: the main field; accent: drawn on top in the signal colour; print: in light mode, ink is shadow, not light. */
const SCENES: Record<DitherVariant, { ink: Field; accent?: Field; print?: boolean }> = {
  runway: { ink: runway, accent: runwayLights, print: true },
  orb: { ink: orb },
  field: { ink: field },
  wave: { ink: wave },
};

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
    const { ink: f, accent: fa, print } = SCENES[variant];
    const s = seedOf(seed || variant);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    let raf = 0, last = 0, w = 0, h = 0, img: ImageData | null = null, rgb: [number, number, number] = [0, 0, 0];
    let acc: [number, number, number] = [255, 90, 31], invert = false;
    const t0 = performance.now();

    const readColor = () => {
      const m = getComputedStyle(canvas).color.match(/[\d.]+/g);
      rgb = m ? [Number(m[0]), Number(m[1]), Number(m[2])] : [0, 0, 0];
      const hex = getComputedStyle(document.documentElement).getPropertyValue("--sys-accent").trim().replace("#", "");
      if (hex.length === 6) acc = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
      invert = !!print && !dark.matches;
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
      const d = img.data, aspect = w / h, px = 1 / h;
      for (let y = 0; y < h; y++) {
        const v = (y + 0.5) / h, row = (y & 7) << 3;
        for (let x = 0; x < w; x++) {
          const u = (x + 0.5) / w, th = BAYER[row + (x & 7)]!;
          const i = (y * w + x) << 2;
          if (fa && fa(u, v, t, aspect, s, px) > th) {
            d[i] = acc[0]; d[i + 1] = acc[1]; d[i + 2] = acc[2]; d[i + 3] = 255;
            continue;
          }
          let b = f(u, v, t, aspect, s, px);
          if (print) b = invert ? Math.pow(1 - b, 1.15) : Math.pow(b, 1.5) * 0.85; // on dark, dimmer: it is dusk
          d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; d[i + 3] = b > th ? 255 : 0;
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
