// A tiny seeded random generator (mulberry32). The whole game draws from one of these, never
// from Math.random, so a staged screenshot scene with a given seed is the same frame every time.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random float in [min, max) from a mulberry32 stream. */
export function range(rng, min, max) {
  return min + rng() * (max - min);
}

/** Random integer in [min, max] inclusive from a mulberry32 stream. */
export function intRange(rng, min, max) {
  return Math.floor(range(rng, min, max + 1));
}

/** One of the array's items, chosen by the stream. */
export function pick(rng, items) {
  return items[Math.floor(rng() * items.length)];
}
