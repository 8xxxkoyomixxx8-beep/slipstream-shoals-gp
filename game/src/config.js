// Slipstream Shoals GP — every constant that shapes the game, in one place.
// Distances are world units; the road is built from segments of SEGMENT_LENGTH units and the
// camera sits CAMERA_HEIGHT units above it. Speeds are world units per second.

export const VIEW = { width: 960, height: 640 };

export const SEGMENT_LENGTH = 200;
export const RUMBLE_LENGTH = 3; // segments per rumble-strip colour band
export const ROAD_WIDTH = 2100; // half-width of the asphalt in world units
export const DRAW_DISTANCE = 170; // segments rendered ahead of the camera
export const CAMERA_HEIGHT = 1050;
export const FIELD_OF_VIEW = 100; // degrees
export const CAMERA_DEPTH = 1 / Math.tan(((FIELD_OF_VIEW / 2) * Math.PI) / 180);
export const PLAYER_Z = CAMERA_HEIGHT * CAMERA_DEPTH; // camera-to-player distance in world units
export const FOG_DENSITY = 5;

export const MAX_SPEED = SEGMENT_LENGTH * 62; // 12,400 units/s, about 300 km/h on the readout
export const BOOST_MAX_SPEED = MAX_SPEED * 1.32;
export const ACCEL = MAX_SPEED / 4.2;
export const BOOST_ACCEL = MAX_SPEED / 1.6;
export const BRAKE = -MAX_SPEED * 1.15;
export const COAST_DECEL = -MAX_SPEED / 6;
export const OFFROAD_DECEL = -MAX_SPEED / 1.1;
export const OFFROAD_LIMIT = MAX_SPEED / 4;
export const CENTRIFUGAL = 0.32; // how hard a curve throws the car toward the outside
export const STEER_RATE = 2.3; // road-widths per second at full speed
export const DRIFT_STEER_MULT = 1.55;
export const DRIFT_CHARGE = 0.34; // boost meter gained per second of clean drift
export const DRIFT_MIN_CHARGE = 0.22; // meter needed for a boost to fire on release
export const BOOST_TIME_PER_CHARGE = 1.7; // seconds of boost per full meter

export const RACE_LAPS = 3;
export const RIVAL_COUNT = 7;
export const COUNTDOWN_SECONDS = 3.2;

export const STEP = 1 / 60; // fixed simulation step, seconds

/** The speedometer's conversion: MAX_SPEED reads as a round 300 km/h. */
export function toKmh(speed) {
  return Math.round((speed / MAX_SPEED) * 300);
}

/** Race-clock formatting: m:ss.mmm */
export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--.---';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.floor((seconds * 1000) % 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

/** 1 -> "1st", 2 -> "2nd", 3 -> "3rd", 4 -> "4th" ... */
export function ordinal(n) {
  const suffix = n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th';
  return `${n}${suffix}`;
}
