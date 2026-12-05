/** Deterministic 32-bit FNV-1a unsigned string hash. */
export function hashString(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic Mulberry32 PRNG returning values in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic PRNG seeded from a string identifier. */
export function prngFromId(id: string): () => number {
  return mulberry32(hashString(id));
}

/** Uniform random float in [min, max). */
export function prngRange(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

/** Uniform random integer in [minInclusive, maxInclusive]. */
export function prngInt(rng: () => number, minInclusive: number, maxInclusive: number): number {
  const lo = Math.ceil(minInclusive);
  const hi = Math.floor(maxInclusive);
  if (hi <= lo) return lo;
  return lo + Math.floor(rng() * (hi - lo + 1));
}
