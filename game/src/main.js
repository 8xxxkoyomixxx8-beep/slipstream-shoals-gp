// Boot and the frame loop: fixed-step simulation behind requestAnimationFrame, keyboard in,
// sound events out, and the ?shot= staging hook the screenshots are taken through.

import { STEP, VIEW } from './config.js';
import { createAudio } from './audio.js';
import { createInput } from './input.js';
import { STATE_COUNTDOWN, STATE_FINISHED, STATE_RACING, STATE_TITLE, createRace, startRace, stepRace, autopilotControls } from './race.js';
import { renderFrame } from './render.js';
import { stageShot } from './shots.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = VIEW.width;
canvas.height = VIEW.height;
const status = document.getElementById('status');

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const seed = Number(params.get('seed') ?? '20261202') >>> 0;

const audio = createAudio();
const input = createInput();
const race = createRace(seed);

let paused = false;
let statusTimer = 0;

function playEvents() {
  for (const event of race.frameEvents) {
    if (event === 'beep') audio.countBeep(false);
    else if (event === 'go') audio.countBeep(true);
    else if (event === 'lap') audio.lapChime();
    else if (event === 'finish') audio.finishFanfare();
    else if (event === 'scrape') audio.scrape();
    else if (event === 'boost' || event === 'pad') audio.boostWhoosh();
    else if (event === 'unlock') audio.unlock();
  }
}

function controlsFromInput() {
  return { steer: input.steer(), up: input.up(), down: input.down(), drift: input.drift() };
}

function handleScreenKeys() {
  if (input.tapped('mute')) audio.toggleMute();
  if (input.tapped('pause') && (race.state === STATE_RACING || race.state === STATE_COUNTDOWN)) {
    paused = !paused;
    input.flush();
    return;
  }
  if (paused) return;
  if (input.tapped('confirm')) {
    audio.unlock();
    if (race.state === STATE_TITLE || race.state === STATE_FINISHED) {
      startRace(race, (seed + Math.floor(race.time)) >>> 0);
      input.flush();
    }
  }
}

function announce(dt) {
  statusTimer -= dt;
  if (statusTimer > 0 || status === null) return;
  statusTimer = 0.5;
  const p = race.player;
  if (race.state === STATE_TITLE) status.textContent = 'Slipstream Shoals GP. Press Enter to race.';
  else if (race.state === STATE_FINISHED) status.textContent = `Finished. Press Enter to race again.`;
  else status.textContent = `Lap ${Math.min(p.lap, 3)} of 3. Speed ${Math.round((p.speed / 12400) * 300)} kilometres per hour.`;
}

if (shotName !== null) {
  // A staged still: build the scene, draw one frame, and say when it is on the canvas.
  stageShot(shotName, race);
  renderFrame(ctx, race, {});
  window.__shotReady = true;
} else {
  let last = performance.now();
  let accumulator = 0;
  const frame = (now) => {
    requestAnimationFrame(frame);
    let elapsed = (now - last) / 1000;
    last = now;
    if (elapsed > 0.25) elapsed = 0.25; // a stalled tab must not teleport the field
    accumulator += elapsed;
    handleScreenKeys();
    while (accumulator >= STEP) {
      accumulator -= STEP;
      if (!paused) {
        const controls = race.state === STATE_TITLE || race.state === STATE_FINISHED ? autopilotControls(race) : controlsFromInput();
        stepRace(race, controls, STEP);
        playEvents();
      }
    }
    renderFrame(ctx, race, { muted: audio.isMuted() });
    if (paused) {
      ctx.fillStyle = 'rgba(10, 6, 18, 0.55)';
      ctx.fillRect(0, 0, VIEW.width, VIEW.height);
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 44px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('PAUSED', VIEW.width / 2, VIEW.height / 2);
      ctx.font = '600 17px system-ui, sans-serif';
      ctx.fillStyle = '#cbb8d9';
      ctx.fillText('Press P to resume', VIEW.width / 2, VIEW.height / 2 + 34);
    }
    const p = race.player;
    audio.update(p.speed / 12400, p.drifting, !paused && race.state !== STATE_TITLE);
    announce(elapsed);
  };
  requestAnimationFrame(frame);
}
