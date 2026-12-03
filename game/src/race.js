// The race itself: the state machine (title, countdown, racing, finished), the player's
// physics (acceleration, curves, off-road, drift-and-boost, boost pads, collisions), the seven
// rival cars and their driving, lap timing and the running order. Rendering only reads this.

import {
  ACCEL, BOOST_ACCEL, BOOST_MAX_SPEED, BOOST_TIME_PER_CHARGE, BRAKE, CENTRIFUGAL, COAST_DECEL,
  COUNTDOWN_SECONDS, DRIFT_CHARGE, DRIFT_MIN_CHARGE, DRIFT_STEER_MULT, MAX_SPEED, OFFROAD_DECEL,
  OFFROAD_LIMIT, PLAYER_Z, RACE_LAPS, RIVAL_COUNT, SEGMENT_LENGTH, STEER_RATE, STEP,
} from './config.js';
import { buildTrack, curveAhead, findSegment } from './track.js';
import { mulberry32, range } from './random.js';

export const STATE_TITLE = 'title';
export const STATE_COUNTDOWN = 'countdown';
export const STATE_RACING = 'racing';
export const STATE_FINISHED = 'finished';

const RIVAL_IDENTITIES = [
  { name: 'VESK', color: '#e2483d', trim: '#ffd9d4' },
  { name: 'MIRA', color: '#f2a03d', trim: '#fff0d8' },
  { name: 'OKON', color: '#3d8be2', trim: '#d8ecff' },
  { name: 'PETRA', color: '#9b59d0', trim: '#f0dcff' },
  { name: 'JUNIPER', color: '#3fae6a', trim: '#dcffe8' },
  { name: 'SOL', color: '#e8c832', trim: '#4a3c00' },
  { name: 'BRINE', color: '#e270b0', trim: '#ffe0f0' },
];
export const PLAYER_IDENTITY = { name: 'YOU', color: '#19b8a6', trim: '#eafffb' };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function createRace(seed = 20261202) {
  const track = buildTrack();
  const race = {
    track,
    state: STATE_TITLE,
    time: 0, // seconds since the race object was made (drives attract mode)
    raceTime: 0, // the official clock, from GO to the finish
    countdownT: 0,
    lastCount: -1,
    banner: null, // { text, sub, t, ttl }
    frameEvents: [],
    shake: 0,
    lastScrapeAt: -10,
    player: null,
    rivals: [],
    particles: [],
    view: { curve: 0 }, // accumulated curve, for the background's parallax drift
    lastSteer: 0, // the steering input of the latest step, for the player car's visual tilt
    rng: mulberry32(seed ^ 0x9e3779b9), // cosmetic jitter (smoke, sparks): seeded, so staged frames repeat
    reset(seed) {
      resetGrid(race, seed);
    },
  };
  resetGrid(race, seed);
  return race;
}

function resetGrid(race, seed) {
  const rng = mulberry32(seed);
  race.rng = mulberry32(seed ^ 0x9e3779b9);
  race.player = {
    x: 0, // lateral offset in road-widths (0 = centre, ±1 = road edge)
    speed: 0,
    position: 0, // camera z, within the lap
    totalDistance: 0,
    lap: 1,
    lapTime: 0,
    lapTimes: [],
    bestLap: Infinity,
    boostMeter: 0,
    boostTime: 0,
    drifting: false,
    offroad: false,
    finished: false,
    finishPosition: 0,
    finalTime: 0,
  };
  race.rivals = [];
  for (let i = 0; i < RIVAL_COUNT; i += 1) {
    const row = Math.floor(i / 2);
    race.rivals.push({
      ...RIVAL_IDENTITIES[i],
      number: i + 2,
      offset: (i % 2 === 0 ? -0.48 : 0.48) + range(rng, -0.06, 0.06),
      totalZ: 620 + row * 430 + range(rng, 0, 120),
      speed: 0,
      topSpeed: MAX_SPEED * range(rng, 0.9, 0.972),
      laneBias: range(rng, -1, 1),
      phase: range(rng, 0, Math.PI * 2),
    });
  }
  race.particles = [];
  race.raceTime = 0;
  race.countdownT = COUNTDOWN_SECONDS;
  race.lastCount = -1;
  race.banner = null;
}

/** Start a race from the title screen: back to the grid, lights about to run. */
export function startRace(race, seed) {
  resetGrid(race, seed);
  race.state = STATE_COUNTDOWN;
  race.frameEvents.push('unlock');
}

/** The player's current placing, 1-based, from total distance covered. */
export function playerPosition(race) {
  let place = 1;
  for (const rival of race.rivals) if (rival.totalZ > race.player.totalDistance) place += 1;
  return place;
}

/** The full running order, player included, longest distance first. */
export function runningOrder(race) {
  const rows = race.rivals.map((r) => ({ name: r.name, color: r.color, distance: r.totalZ, isPlayer: false }));
  rows.push({ name: PLAYER_IDENTITY.name, color: PLAYER_IDENTITY.color, distance: race.player.totalDistance, isPlayer: true });
  rows.sort((a, b) => b.distance - a.distance);
  return rows;
}

/**
 * One fixed step of the world. `controls` is { steer, up, down, drift } — from the keyboard in
 * a real game, from the autopilot on the title and results screens and in staged screenshots.
 */
export function stepRace(race, controls, dt = STEP) {
  race.time += dt;
  race.frameEvents.length = 0;
  if (race.banner !== null) {
    race.banner.t += dt;
    if (race.banner.t >= race.banner.ttl) race.banner = null;
  }
  updateParticles(race, dt);

  if (race.state === STATE_COUNTDOWN) {
    race.countdownT -= dt;
    const count = Math.ceil(race.countdownT);
    if (count !== race.lastCount && count >= 1) {
      race.lastCount = count;
      race.frameEvents.push('beep');
    }
    if (race.countdownT <= 0) {
      race.state = STATE_RACING;
      race.banner = { text: 'GO!', sub: '', t: 0, ttl: 0.9 };
      race.frameEvents.push('go');
    }
    return;
  }

  const driving = race.state === STATE_RACING || race.state === STATE_TITLE || race.state === STATE_FINISHED;
  if (!driving) return;
  race.lastSteer = controls.steer;
  if (race.state === STATE_RACING && !race.player.finished) race.raceTime += dt;

  updatePlayer(race, controls, dt);
  updateRivals(race, dt);
  collide(race, dt);
}

function updatePlayer(race, controls, dt) {
  const p = race.player;
  const track = race.track;
  const playerSegment = findSegment(track, p.position + PLAYER_Z);
  const speedPercent = p.speed / MAX_SPEED;

  // Steering: faster cars answer the wheel more; drifting answers it most of all.
  const wasDrifting = p.drifting;
  p.drifting = controls.drift && controls.steer !== 0 && speedPercent > 0.42 && Math.abs(p.x) <= 1.02;
  const steerAuthority = STEER_RATE * (0.3 + 0.7 * speedPercent) * (p.drifting ? DRIFT_STEER_MULT : 1);
  p.x += controls.steer * steerAuthority * dt;
  if (p.drifting) {
    // The rear steps out: the car slides further in the steering direction and sheds a little speed.
    p.x += controls.steer * dt * 0.85 * speedPercent;
    p.speed += (-MAX_SPEED / 15) * dt;
    p.boostMeter = Math.min(1, p.boostMeter + DRIFT_CHARGE * dt);
    spawnSmoke(race);
  } else if (wasDrifting) {
    // Drift released: a charged meter fires as boost, an undercharged one fizzles away.
    if (p.boostMeter >= DRIFT_MIN_CHARGE) {
      p.boostTime = Math.max(p.boostTime, p.boostMeter * BOOST_TIME_PER_CHARGE);
      race.frameEvents.push('boost');
    }
    p.boostMeter = 0;
  }

  // Curves throw the car outward, harder the faster it goes.
  p.x -= dt * speedPercent * speedPercent * playerSegment.curve * CENTRIFUGAL;
  race.view.curve += playerSegment.curve * speedPercent * dt * 1.35;

  // Boost pads painted on the asphalt give a free burst.
  if (playerSegment.boostPad && Math.abs(p.x) < 0.55 && p.speed > MAX_SPEED * 0.2 && p.boostTime < 0.75) {
    p.boostTime = 0.85;
    race.frameEvents.push('pad');
  }
  if (p.boostTime > 0) p.boostTime -= dt;

  // Longitudinal forces.
  const boosting = p.boostTime > 0;
  const topSpeed = boosting ? BOOST_MAX_SPEED : MAX_SPEED;
  if (controls.up) p.speed += (boosting ? BOOST_ACCEL : ACCEL) * dt;
  else if (controls.down) p.speed += BRAKE * dt;
  else p.speed += COAST_DECEL * dt;
  p.offroad = Math.abs(p.x) > 1;
  if (p.offroad && p.speed > OFFROAD_LIMIT) p.speed += OFFROAD_DECEL * dt;
  if (!boosting && p.speed > MAX_SPEED) p.speed += COAST_DECEL * 2.2 * dt; // settle back after a boost
  p.speed = clamp(p.speed, 0, BOOST_MAX_SPEED);
  race.shake = p.offroad && p.speed > MAX_SPEED * 0.08 ? Math.min(1, p.speed / MAX_SPEED) : 0;

  // The wall of the world: scrape along the edge rather than leaving the coast.
  if (Math.abs(p.x) > 2.45) {
    p.x = Math.sign(p.x) * 2.45;
    if (p.speed > MAX_SPEED * 0.3) {
      p.speed *= 0.985;
      if (race.time - race.lastScrapeAt > 0.3) {
        race.lastScrapeAt = race.time;
        race.frameEvents.push('scrape');
        spawnSparks(race, Math.sign(p.x));
      }
    }
  }

  // Advance, watching for the start/finish line.
  const lapBefore = Math.floor(p.totalDistance / track.length);
  p.position += p.speed * dt;
  p.totalDistance += p.speed * dt;
  if (p.position >= track.length) p.position -= track.length;
  const lapAfter = Math.floor(p.totalDistance / track.length);
  if (race.state === STATE_RACING && !p.finished) {
    p.lapTime += dt;
    if (lapAfter > lapBefore) {
      p.lapTimes.push(p.lapTime);
      p.bestLap = Math.min(p.bestLap, p.lapTime);
      p.lapTime = 0;
      p.lap = lapAfter + 1;
      if (p.lap > RACE_LAPS) {
        p.finished = true;
        p.finalTime = race.raceTime;
        p.finishPosition = playerPosition(race);
        race.state = STATE_FINISHED;
        race.banner = { text: 'FINISH!', sub: '', t: 0, ttl: 3.2 };
        race.frameEvents.push('finish');
      } else {
        race.banner = p.lap === RACE_LAPS
          ? { text: 'FINAL LAP', sub: '', t: 0, ttl: 2.2 }
          : { text: `LAP ${p.lap}`, sub: '', t: 0, ttl: 1.6 };
        race.frameEvents.push('lap');
      }
    }
  }
}

function updateRivals(race, dt) {
  const track = race.track;
  const p = race.player;
  for (const rival of race.rivals) {
    const seg = findSegment(track, rival.totalZ);
    const ahead = curveAhead(track, seg.index, 14);
    // The racing line: lean against the coming curve, with a slow personal weave on top.
    const line = clamp(-ahead * 0.085, -0.74, 0.74) + rival.laneBias * 0.22 + Math.sin(rival.totalZ * 0.00004 + rival.phase) * 0.1;
    let desired = line;
    // Traffic: if a car (or the player) is just ahead in this lane, lift and look for a gap.
    let target = rival.topSpeed * (Math.abs(ahead) >= 6 ? 0.8 : Math.abs(ahead) >= 4 ? 0.89 : Math.abs(ahead) >= 2 ? 0.96 : 1);
    for (const other of race.rivals) {
      if (other === rival) continue;
      const gap = other.totalZ - rival.totalZ;
      if (gap > 0 && gap < 340 && Math.abs(other.offset - rival.offset) < 0.55) {
        target = Math.min(target, other.speed * 0.99);
        desired = rival.offset + (rival.offset <= other.offset ? -0.5 : 0.5);
      }
    }
    const playerGap = p.totalDistance - rival.totalZ;
    if (playerGap > 0 && playerGap < 340 && Math.abs(p.x - rival.offset) < 0.55) {
      target = Math.min(target, p.speed * 0.99);
      desired = rival.offset + (rival.offset <= p.x ? -0.5 : 0.5);
    }
    // A gentle rubber band keeps the field close for the whole race, win or lose.
    if (race.state === STATE_RACING && !p.finished) {
      const gapToPlayer = rival.totalZ - p.totalDistance;
      if (gapToPlayer < -2600) target *= 1.05;
      else if (gapToPlayer > 2600) target *= 0.955;
    }
    rival.offset += clamp(desired - rival.offset, -0.85 * dt, 0.85 * dt);
    rival.offset = clamp(rival.offset, -0.92, 0.92);
    // Approach the target speed: a car's own acceleration going up, strong brakes coming down.
    const approach = rival.speed < target ? (MAX_SPEED / 5.2) * dt : -MAX_SPEED * dt;
    rival.speed = clamp(rival.speed + clamp(target - rival.speed, Math.min(0, approach), Math.max(0, approach)), 0, BOOST_MAX_SPEED);
    rival.totalZ += rival.speed * dt;
  }
}

function collide(race, dt) {
  void dt;
  const p = race.player;
  for (const rival of race.rivals) {
    const dz = rival.totalZ - p.totalDistance;
    if (Math.abs(dz) >= 250) continue;
    const dx = rival.offset - p.x;
    if (Math.abs(dx) >= 0.62) continue;
    if (dz > 0 && p.speed > rival.speed) {
      // Ran into the back of a rival ahead: speed bleeds off and the car is pushed aside.
      p.speed = rival.speed * 0.94;
      p.x -= Math.sign(dx === 0 ? 1 : dx) * (0.62 - Math.abs(dx)) * 0.7;
      if (race.time - race.lastScrapeAt > 0.3) {
        race.lastScrapeAt = race.time;
        race.frameEvents.push('scrape');
        spawnSparks(race, -Math.sign(dx === 0 ? 1 : dx));
      }
    } else if (dz < 0 && rival.speed > p.speed * 1.04) {
      // A rival rear-ending the player checks up instead — but only from behind:
      // applied either side of the player, this rule and the one above ratchet
      // both cars down to a crawl when they run side by side.
      rival.speed = p.speed * 0.97;
    }
  }
}

function spawnSmoke(race) {
  const p = race.player;
  race.particles.push({
    kind: 'smoke', z: (p.position + PLAYER_Z) % race.track.length, offset: p.x + (race.rng() - 0.5) * 0.14,
    age: 0, ttl: 0.55 + race.rng() * 0.3, size: 260 + race.rng() * 160,
  });
  if (race.particles.length > 90) race.particles.splice(0, race.particles.length - 90);
}

function spawnSparks(race, side) {
  const p = race.player;
  for (let i = 0; i < 5; i += 1) {
    race.particles.push({
      kind: 'spark', z: (p.position + PLAYER_Z) % race.track.length, offset: p.x + side * 0.32,
      age: 0, ttl: 0.28, size: 90 + race.rng() * 90,
    });
  }
}

function updateParticles(race, dt) {
  for (const particle of race.particles) particle.age += dt;
  race.particles = race.particles.filter((particle) => particle.age < particle.ttl);
}

/**
 * The autopilot: drives the player car well enough to show the game off — used by the title
 * screen's attract mode, the results screen's background and the staged screenshots.
 */
export function autopilotControls(race) {
  const p = race.player;
  const seg = findSegment(race.track, p.position + PLAYER_Z);
  const ahead = curveAhead(race.track, seg.index, 16);
  const target = clamp(-ahead * 0.085, -0.74, 0.74);
  const steer = p.x < target - 0.07 ? 1 : p.x > target + 0.07 ? -1 : 0;
  const speedPercent = p.speed / MAX_SPEED;
  const hardCorner = Math.abs(ahead) >= 6;
  return {
    steer,
    up: !(hardCorner && speedPercent > 0.8),
    down: hardCorner && speedPercent > 0.86,
    drift: hardCorner && speedPercent > 0.62 && steer !== 0,
  };
}

export { SEGMENT_LENGTH };
