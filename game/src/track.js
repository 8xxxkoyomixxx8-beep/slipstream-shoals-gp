// The Slipstream Shoals circuit: a closed loop of segments built from straights, curves and
// hills along a sunset coast. Each segment knows its curve, its start and end heights, the
// scenery billboards standing beside it and whether a boost pad is painted on its asphalt.

import { RUMBLE_LENGTH, SEGMENT_LENGTH } from './config.js';
import { mulberry32, range } from './random.js';

export const SCENERY_PALM = 'palm';
export const SCENERY_ROCK = 'rock';
export const SCENERY_SIGN = 'sign';
export const SCENERY_TOWER = 'tower';
export const SCENERY_STAND = 'stand';

const CURVE = { none: 0, easy: 2, medium: 4, hard: 6 };
const LENGTH = { short: 25, medium: 50, long: 100 };
const HILL = { none: 0, low: 20, medium: 40, high: 60 };

function makeSegment(index, curve, y1, y2) {
  const n = Math.floor(index / RUMBLE_LENGTH) % 2;
  return {
    index,
    curve,
    p1: { world: { y: y1, z: index * SEGMENT_LENGTH }, camera: {}, screen: {} },
    p2: { world: { y: y2, z: (index + 1) * SEGMENT_LENGTH }, camera: {}, screen: {} },
    colour: {
      road: n === 0 ? '#707078' : '#68686f',
      ground: n === 0 ? '#e3c98f' : '#dcbf83',
      rumble: n === 0 ? '#d8443c' : '#f2ede2',
      lane: n === 0 ? '#f5efdd' : null,
    },
    scenery: [],
    boostPad: false,
    looped: false,
    clip: 0,
    fog: 0,
  };
}

/** The circuit, drawn as a list of (enter, hold, leave, curve, hill) road-building stretches. */
const CIRCUIT_PLAN = [
  [LENGTH.medium, LENGTH.medium, LENGTH.medium, CURVE.none, HILL.none], // start/finish straight
  [LENGTH.short, LENGTH.short, LENGTH.short, CURVE.easy, HILL.low], // lighthouse bend (right)
  [LENGTH.short, LENGTH.short, LENGTH.short, CURVE.none, HILL.medium], // climb to the bluff
  [LENGTH.medium, LENGTH.short, LENGTH.medium, -CURVE.medium, HILL.low], // bluff sweeper (left)
  [LENGTH.short, LENGTH.short, LENGTH.short, CURVE.none, -HILL.medium], // the drop
  [LENGTH.short, LENGTH.medium, LENGTH.short, CURVE.hard, HILL.none], // harbour hairpin approach
  [LENGTH.short, LENGTH.short, LENGTH.short, -CURVE.hard, HILL.low], // hairpin itself (left)
  [LENGTH.short, LENGTH.short, LENGTH.short, CURVE.none, HILL.none], // harbour straight
  [LENGTH.medium, LENGTH.short, LENGTH.medium, CURVE.medium, HILL.medium], // dunes climb (right)
  [LENGTH.short, LENGTH.short, LENGTH.short, -CURVE.easy, -HILL.low], // dune crest flick (left)
  [LENGTH.short, LENGTH.short, LENGTH.short, CURVE.none, -HILL.medium], // descent to the shore
  [LENGTH.medium, LENGTH.medium, LENGTH.medium, -CURVE.medium, HILL.none], // long shore sweeper (left)
  [LENGTH.short, LENGTH.short, LENGTH.short, CURVE.easy, HILL.low], // final kink (right)
];

export function buildTrack() {
  const segments = [];
  let lastY = 0;

  function addStretch(enter, hold, leave, curve, hill) {
    const startY = lastY;
    const endY = startY + hill * SEGMENT_LENGTH; // the climb, spread over the enter stretch
    const total = enter + hold + leave;
    for (let n = 0; n < total; n += 1) {
      // Height rises smoothly across the enter stretch and holds for the rest of the stretch.
      const y1 = startY + (endY - startY) * easeInOut(Math.min(1, n / enter));
      const y2 = startY + (endY - startY) * easeInOut(Math.min(1, (n + 1) / enter));
      segments.push(makeSegment(segments.length, curve, y1, y2));
    }
    lastY = endY;
  }

  for (const [enter, hold, leave, curve, hill] of CIRCUIT_PLAN) addStretch(enter, hold, leave, curve, hill);

  // Close the loop smoothly: blend the final height back to the start height over the last
  // stretch so the seam at the start/finish line is flat.
  const blendFrom = segments.length - LENGTH.medium;
  const seamY = segments[0].p1.world.y;
  for (let i = blendFrom; i < segments.length; i += 1) {
    const t = (i - blendFrom) / (segments.length - blendFrom);
    const seg = segments[i];
    seg.p1.world.y = lerp(seg.p1.world.y, seamY, easeInOut(t));
    seg.p2.world.y = lerp(seg.p2.world.y, seamY, easeInOut(Math.min(1, t + 1 / (segments.length - blendFrom))));
  }
  segments[segments.length - 1].p2.world.y = seamY;

  decorate(segments);
  return { segments, length: segments.length * SEGMENT_LENGTH, segmentCount: segments.length };
}

function easeInOut(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}
function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Palms, rocks, signs and the start-line grandstand, plus boost pads before the big corners. */
function decorate(segments) {
  const rng = mulberry32(0x5eed);
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    const roll = rng();
    if (i > 4 && roll < 0.16) {
      seg.scenery.push({ type: SCENERY_PALM, offset: rng() < 0.5 ? -range(rng, 2.1, 3.4) : range(rng, 2.1, 3.4), variant: rng() });
    } else if (roll < 0.23) {
      seg.scenery.push({ type: SCENERY_ROCK, offset: rng() < 0.5 ? -range(rng, 1.9, 2.8) : range(rng, 1.9, 2.8), variant: rng() });
    } else if (roll < 0.28 && seg.curve !== 0) {
      // A chevron board on the outside of a corner, warning of the turn.
      seg.scenery.push({ type: SCENERY_SIGN, offset: seg.curve > 0 ? -2.0 : 2.0, variant: Math.sign(seg.curve) });
    }
    if (i % 97 === 40) seg.scenery.push({ type: SCENERY_TOWER, offset: 3.6, variant: rng() });
  }
  // The grandstand and gantry crowd around the start/finish line (segment 0).
  for (let i = 0; i < 10; i += 1) {
    segments[i].scenery.push({ type: SCENERY_STAND, offset: -3.4, variant: i / 10 });
    segments[i].scenery.push({ type: SCENERY_STAND, offset: 3.4, variant: (i + 3) / 10 });
  }
  // Boost pads: on the exit of the hairpin, the shore sweeper and the start straight.
  markPads(segments, 0.31);
  markPads(segments, 0.55);
  markPads(segments, 0.985);
}

function markPads(segments, lapFraction) {
  const start = Math.floor(segments.length * lapFraction);
  for (let i = 0; i < 6; i += 1) {
    const seg = segments[(start + i) % segments.length];
    seg.boostPad = true;
  }
}

/** The segment containing world position z (wraps around the loop). */
export function findSegment(track, z) {
  const idx = Math.floor(z / SEGMENT_LENGTH) % track.segmentCount;
  return track.segments[(idx + track.segmentCount) % track.segmentCount];
}

/** The sharpest curve value within `count` segments ahead of segment index `from`. */
export function curveAhead(track, from, count) {
  let sharpest = 0;
  for (let n = 0; n < count; n += 1) {
    const seg = track.segments[(from + n) % track.segmentCount];
    if (Math.abs(seg.curve) > Math.abs(sharpest)) sharpest = seg.curve;
  }
  return sharpest;
}
