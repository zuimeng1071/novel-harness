export function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value));
}

/** Progress in [0, 1] over [start, end]. Works for seconds. */
export function ramp(value: number, start: number, end: number): number {
  if (end === start) return value >= end ? 1 : 0;
  return clamp((value - start) / (end - start));
}

export function easeOutCubic(value: number): number {
  const t = clamp(value);
  return 1 - Math.pow(1 - t, 3);
}

export function easeOutQuint(value: number): number {
  const t = clamp(value);
  return 1 - Math.pow(1 - t, 5);
}

export function easeInCubic(value: number): number {
  const t = clamp(value);
  return t * t * t;
}

export function easeInOutCubic(value: number): number {
  const t = clamp(value);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function smoothstep(edge0: number, edge1: number, value: number): number {
  if (edge0 === edge1) return value >= edge1 ? 1 : 0;
  const t = clamp((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * A layer that fades in from inAt and fades out after outAt.
 * With inAt <= 0 it starts fully present; with outAt >= 999 it never leaves.
 */
export function layerOpacity(t: number, inAt: number, outAt: number, fade = 0.32): number {
  const enter = inAt <= 0 ? 1 : ramp(t, inAt - fade, inAt);
  const leave = outAt >= 999 ? 0 : ramp(t, outAt, outAt + fade);
  return enter * (1 - leave);
}

export function lerp(from: number, to: number, progress: number): number {
  return from + (to - from) * progress;
}

/** Character-safe slicing (Chinese punctuation rarely needs surrogate pairs, but be safe). */
export function takeChars(text: string, count: number): string {
  return Array.from(text).slice(0, Math.max(0, count)).join('');
}

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
