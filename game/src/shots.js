// The screenshot scenes behind ?shot=title|race|drift|finish. Each one builds a fresh race and
// plays the real rules forward with the autopilot (or a forced drift) for a fixed number of
// fixed steps, so the frame is what the game really looks like and the same seed always gives
// the same frame.

import { MAX_SPEED, PLAYER_Z, STEP } from './config.js';
import { STATE_FINISHED, STATE_RACING, STATE_TITLE, autopilotControls, stepRace } from './race.js';

function runSteps(race, seconds, controlsFor) {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i += 1) stepRace(race, controlsFor(race), STEP);
}

const autopilot = (race) => autopilotControls(race);

/** Place the player car so its nose sits in the given segment, on lap `lap`, at `speed`. */
function placePlayer(race, segmentIndex, lap, speed, x) {
  const p = race.player;
  const carZ = segmentIndex * 200 + 100;
  p.position = (carZ - PLAYER_Z + race.track.length) % race.track.length;
  p.totalDistance = (lap - 1) * race.track.length + p.position;
  p.lap = lap;
  p.speed = speed;
  p.x = x;
}

function placeRival(race, i, aheadOfPlayer, offset, speed) {
  const rival = race.rivals[i];
  rival.totalZ = race.player.totalDistance + aheadOfPlayer;
  rival.offset = offset;
  rival.speed = speed;
}

/**
 * Set `race` to the named scene. Returns nothing; main.js renders one frame afterwards.
 */
export function stageShot(name, race) {
  if (name === 'race') return stageRace(race);
  if (name === 'drift') return stageDrift(race);
  if (name === 'finish') return stageFinish(race);
  return stageTitle(race);
}

function stageTitle(race) {
  race.state = STATE_TITLE;
  // Attract mode: let the field drive itself around the coast for a while.
  runSteps(race, 11, autopilot);
  race.time = 12.5; // a fixed clock, so the blinking prompt is lit in the still
}

function stageRace(race) {
  race.state = STATE_RACING;
  // Lap 2, on the dunes climb (a right curve past a lighthouse), tucked in behind two rivals
  // with a boost firing — the chase the game is about.
  placePlayer(race, 786, 2, MAX_SPEED * 0.82, 0.5);
  const p = race.player;
  race.raceTime = 41.26;
  p.lapTime = 12.4;
  p.lapTimes = [28.93];
  p.bestLap = 28.93;
  p.boostMeter = 0;
  p.boostTime = 1.15;
  runSteps(race, 0.5, autopilot);
  // Place the field only now, around the player's final position: half a second of
  // live traffic closes placed gaps unpredictably, and the still needs exact spacing.
  placeRival(race, 0, 2600, 0.3, MAX_SPEED * 0.8);
  placeRival(race, 1, 4300, -0.35, MAX_SPEED * 0.83);
  placeRival(race, 2, -1500, -0.1, MAX_SPEED * 0.86);
  placeRival(race, 3, 6800, 0.1, MAX_SPEED * 0.88);
  placeRival(race, 4, -3800, 0.5, MAX_SPEED * 0.78);
  placeRival(race, 5, 9800, -0.55, MAX_SPEED * 0.9);
  placeRival(race, 6, -6500, 0.2, MAX_SPEED * 0.75);
  // Freeze the chase at full pace: the boost still firing, the speedometer near the top.
  p.speed = MAX_SPEED * 0.88;
  p.boostTime = 0.9;
  p.x = 0.35;
  race.banner = null;
}

function stageDrift(race) {
  race.state = STATE_RACING;
  // Lap 1, into the harbour hairpin (the hard left), already sliding with the meter half charged.
  placePlayer(race, 616, 1, MAX_SPEED * 0.66, 0.42);
  const p = race.player;
  race.raceTime = 17.85;
  p.lapTime = 17.85;
  p.boostMeter = 0.52;
  placeRival(race, 0, 3400, -0.3, MAX_SPEED * 0.7);
  placeRival(race, 1, -1300, 0.44, MAX_SPEED * 0.63);
  placeRival(race, 2, 5600, 0.2, MAX_SPEED * 0.74);
  placeRival(race, 3, -3200, -0.5, MAX_SPEED * 0.6);
  placeRival(race, 4, 8200, 0.55, MAX_SPEED * 0.77);
  placeRival(race, 5, -5600, 0.05, MAX_SPEED * 0.58);
  placeRival(race, 6, 11800, -0.2, MAX_SPEED * 0.8);
  runSteps(race, 0.45, () => ({ steer: -1, up: true, down: false, drift: true }));
  race.banner = null;
}

function stageFinish(race) {
  race.state = STATE_FINISHED;
  const p = race.player;
  // The race just ended: third place, three clean laps on the card.
  placePlayer(race, 60, 3, MAX_SPEED * 0.55, 0.05);
  p.totalDistance = 3 * race.track.length + p.position;
  p.finished = true;
  p.finishPosition = 3;
  p.finalTime = 88.42;
  p.lapTimes = [29.81, 28.93, 29.68];
  p.bestLap = 28.93;
  race.raceTime = 88.42;
  placeRival(race, 0, 5200, 0.3, MAX_SPEED * 0.7);
  placeRival(race, 1, 2100, -0.35, MAX_SPEED * 0.66);
  placeRival(race, 2, -2600, 0.15, MAX_SPEED * 0.6);
  placeRival(race, 3, -6100, -0.45, MAX_SPEED * 0.57);
  placeRival(race, 4, -9800, 0.5, MAX_SPEED * 0.54);
  placeRival(race, 5, -14500, -0.1, MAX_SPEED * 0.5);
  placeRival(race, 6, -19800, 0.25, MAX_SPEED * 0.47);
  runSteps(race, 1.6, autopilot);
  race.banner = null;
  race.state = STATE_FINISHED; // the autopilot steps keep it finished, but be explicit for the panel
  race.time = 12.5; // a fixed clock, so the blinking prompt is lit in the still
}
