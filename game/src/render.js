// Everything drawn: the sunset sky and shore, the segment road with its rumble strips, lane
// lines, boost pads and start-line chequers, the scenery billboards and start gantry, rival
// cars, drift smoke, the player's car, and every screen of text (HUD, countdown, title, results).

import {
  CAMERA_DEPTH, CAMERA_HEIGHT, DRAW_DISTANCE, PLAYER_Z, ROAD_WIDTH, RACE_LAPS, SEGMENT_LENGTH,
  VIEW, formatTime, ordinal, toKmh,
} from './config.js';
import { PLAYER_IDENTITY, STATE_COUNTDOWN, STATE_FINISHED, STATE_RACING, STATE_TITLE, playerPosition, runningOrder } from './race.js';
import { SCENERY_PALM, SCENERY_ROCK, SCENERY_SIGN, SCENERY_STAND, SCENERY_TOWER, findSegment } from './track.js';

const W = VIEW.width;
const H = VIEW.height;
const FOG_COLOUR = '#e8907c';

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function project(point, cameraX, cameraY, cameraZ) {
  point.camera.x = 0 - cameraX;
  point.camera.y = point.world.y - cameraY;
  point.camera.z = point.world.z - cameraZ;
  point.screen.scale = CAMERA_DEPTH / point.camera.z;
  point.screen.x = Math.round(W / 2 + (point.screen.scale * point.camera.x * W) / 2);
  point.screen.y = Math.round(H / 2 - (point.screen.scale * point.camera.y * H) / 2);
  point.screen.w = Math.round((point.screen.scale * ROAD_WIDTH * W) / 2);
}

function polygon(ctx, x1, y1, x2, y2, x3, y3, x4, y4, colour) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.lineTo(x4, y4);
  ctx.closePath();
  ctx.fill();
}

/** One road segment: ground band, rumble strips, asphalt, lane lines, pads and chequers. */
function drawSegment(ctx, seg, fog) {
  const { p1, p2 } = seg;
  ctx.fillStyle = seg.colour.ground;
  ctx.fillRect(0, p2.screen.y, W, p1.screen.y - p2.screen.y);

  const r1 = p1.screen.w * 1.22;
  const r2 = p2.screen.w * 1.22;
  polygon(ctx, p1.screen.x - r1, p1.screen.y, p1.screen.x + r1, p1.screen.y, p2.screen.x + r2, p2.screen.y, p2.screen.x - r2, p2.screen.y, seg.colour.rumble);
  polygon(ctx, p1.screen.x - p1.screen.w, p1.screen.y, p1.screen.x + p1.screen.w, p1.screen.y, p2.screen.x + p2.screen.w, p2.screen.y, p2.screen.x - p2.screen.w, p2.screen.y, seg.colour.road);

  if (seg.colour.lane !== null) {
    for (const laneAt of [-0.34, 0.34]) {
      const l1 = p1.screen.w * 0.035;
      const l2 = p2.screen.w * 0.035;
      const c1 = p1.screen.x + p1.screen.w * laneAt;
      const c2 = p2.screen.x + p2.screen.w * laneAt;
      polygon(ctx, c1 - l1, p1.screen.y, c1 + l1, p1.screen.y, c2 + l2, p2.screen.y, c2 - l2, p2.screen.y, seg.colour.lane);
    }
  }
  if (seg.boostPad) {
    // Twin chevron bands across the middle of the road, pointing the way on.
    for (const band of [0.22, 0.62]) {
      const ya = lerp(p1.screen.y, p2.screen.y, band);
      const yb = lerp(p1.screen.y, p2.screen.y, band + 0.2);
      const xa = lerp(p1.screen.x, p2.screen.x, band);
      const xb = lerp(p1.screen.x, p2.screen.x, band + 0.2);
      const wa = lerp(p1.screen.w, p2.screen.w, band) * 0.52;
      const wb = lerp(p1.screen.w, p2.screen.w, band + 0.2) * 0.52;
      ctx.fillStyle = seg.index % 2 === 0 ? '#19b8a6' : '#7fe8da';
      ctx.beginPath();
      ctx.moveTo(xa - wa, ya);
      ctx.lineTo(xa, lerp(ya, yb, -0.35));
      ctx.lineTo(xa + wa, ya);
      ctx.lineTo(xb + wb, yb);
      ctx.lineTo(xb, lerp(ya, yb, 1.35));
      ctx.lineTo(xb - wb, yb);
      ctx.closePath();
      ctx.fill();
    }
  }
  if (seg.index === 0) {
    // The start/finish line: two rows of chequers across the whole road.
    const cols = 10;
    for (let row = 0; row < 2; row += 1) {
      const ya = lerp(p1.screen.y, p2.screen.y, row * 0.5);
      const yb = lerp(p1.screen.y, p2.screen.y, row * 0.5 + 0.5);
      for (let c = 0; c < cols; c += 1) {
        const xa1 = lerp(p1.screen.x - p1.screen.w, p1.screen.x + p1.screen.w, c / cols);
        const xa2 = lerp(p1.screen.x - p1.screen.w, p1.screen.x + p1.screen.w, (c + 1) / cols);
        const xb1 = lerp(p2.screen.x - p2.screen.w, p2.screen.x + p2.screen.w, c / cols);
        const xb2 = lerp(p2.screen.x - p2.screen.w, p2.screen.x + p2.screen.w, (c + 1) / cols);
        polygon(ctx, xa1, ya, xa2, ya, xb2, yb, xb1, yb, (c + row) % 2 === 0 ? '#15151c' : '#f5f2e8');
      }
    }
  }
  if (fog > 0.02) {
    ctx.globalAlpha = Math.min(0.92, fog);
    ctx.fillStyle = FOG_COLOUR;
    ctx.fillRect(0, p2.screen.y, W, p1.screen.y - p2.screen.y);
    ctx.globalAlpha = 1;
  }
}

/** A rear-view racing car, drawn with paths: wing, body, cabin, wheels, lights, number roundel. */
export function drawCar(ctx, cx, groundY, widthPx, identity, number, opts = {}) {
  const w = widthPx;
  const h = w * 0.52;
  const x0 = cx - w / 2;
  const y0 = groundY - h;
  ctx.save();
  if (opts.tilt !== undefined && opts.tilt !== 0) {
    ctx.translate(cx, groundY);
    ctx.rotate(opts.tilt);
    ctx.translate(-cx, -groundY);
  }
  // Shadow.
  ctx.fillStyle = 'rgba(10, 6, 16, 0.35)';
  ctx.beginPath();
  ctx.ellipse(cx, groundY - h * 0.02, w * 0.52, h * 0.09, 0, 0, Math.PI * 2);
  ctx.fill();
  // Wheels.
  ctx.fillStyle = '#17171d';
  for (const side of [-1, 1]) {
    const wx = cx + side * w * 0.40;
    roundRect(ctx, wx - w * 0.085, groundY - h * 0.34, w * 0.17, h * 0.34, w * 0.04);
    ctx.fill();
    ctx.fillStyle = '#3c3c46';
    roundRect(ctx, wx - w * 0.045, groundY - h * 0.26, w * 0.09, h * 0.18, w * 0.03);
    ctx.fill();
    ctx.fillStyle = '#17171d';
  }
  // Rear wing.
  ctx.fillStyle = identity.trim;
  roundRect(ctx, x0 + w * 0.06, y0 + h * 0.02, w * 0.88, h * 0.13, h * 0.05);
  ctx.fill();
  ctx.fillStyle = identity.color;
  roundRect(ctx, x0 + w * 0.16, y0 + h * 0.13, w * 0.09, h * 0.2, h * 0.03);
  ctx.fill();
  roundRect(ctx, x0 + w * 0.75, y0 + h * 0.13, w * 0.09, h * 0.2, h * 0.03);
  ctx.fill();
  // Body.
  ctx.fillStyle = identity.color;
  roundRect(ctx, x0 + w * 0.10, y0 + h * 0.30, w * 0.80, h * 0.52, h * 0.16);
  ctx.fill();
  // Cabin and engine cover stripe.
  ctx.fillStyle = '#20242e';
  roundRect(ctx, x0 + w * 0.30, y0 + h * 0.16, w * 0.40, h * 0.30, h * 0.12);
  ctx.fill();
  ctx.fillStyle = identity.trim;
  roundRect(ctx, x0 + w * 0.455, y0 + h * 0.30, w * 0.09, h * 0.52, h * 0.04);
  ctx.fill();
  // Taillights.
  ctx.fillStyle = '#ff3b30';
  roundRect(ctx, x0 + w * 0.15, y0 + h * 0.60, w * 0.16, h * 0.10, h * 0.04);
  ctx.fill();
  roundRect(ctx, x0 + w * 0.69, y0 + h * 0.60, w * 0.16, h * 0.10, h * 0.04);
  ctx.fill();
  // Diffuser.
  ctx.fillStyle = '#23232b';
  roundRect(ctx, x0 + w * 0.30, y0 + h * 0.80, w * 0.40, h * 0.14, h * 0.04);
  ctx.fill();
  // Number roundel.
  if (w > 60) {
    ctx.fillStyle = '#f7f3e8';
    ctx.beginPath();
    ctx.arc(cx, y0 + h * 0.55, w * 0.105, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1c1c24';
    ctx.font = `700 ${Math.round(w * 0.13)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(number), cx, y0 + h * 0.56);
  }
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** One scenery billboard, anchored to the road surface at its segment. */
function drawScenery(ctx, item, screenX, groundY, scale) {
  const unit = (scale * ROAD_WIDTH * W) / 2; // pixels per road half-width at this depth
  if (item.type === SCENERY_PALM) {
    const hgt = unit * (1.5 + item.variant * 0.5);
    const lean = (item.variant - 0.5) * unit * 0.22;
    ctx.strokeStyle = '#7a5230';
    ctx.lineWidth = Math.max(1, unit * 0.05);
    ctx.beginPath();
    ctx.moveTo(screenX, groundY);
    ctx.quadraticCurveTo(screenX + lean * 0.4, groundY - hgt * 0.6, screenX + lean, groundY - hgt);
    ctx.stroke();
    ctx.strokeStyle = '#2e8b57';
    ctx.lineWidth = Math.max(1, unit * 0.035);
    for (let f = 0; f < 6; f += 1) {
      const ang = Math.PI * (0.08 + (f / 6) * 0.84);
      const fx = screenX + lean + Math.cos(ang) * unit * 0.52;
      const fy = groundY - hgt + Math.sin(ang) * unit * 0.16 + unit * 0.12;
      ctx.beginPath();
      ctx.moveTo(screenX + lean, groundY - hgt);
      ctx.quadraticCurveTo(screenX + lean + Math.cos(ang) * unit * 0.3, groundY - hgt - unit * 0.1, fx, fy);
      ctx.stroke();
    }
  } else if (item.type === SCENERY_ROCK) {
    const wdt = unit * (0.55 + item.variant * 0.4);
    const hgt = unit * (0.3 + item.variant * 0.25);
    ctx.fillStyle = '#8d7d72';
    ctx.beginPath();
    ctx.moveTo(screenX - wdt / 2, groundY);
    ctx.lineTo(screenX - wdt * 0.2, groundY - hgt);
    ctx.lineTo(screenX + wdt * 0.25, groundY - hgt * 0.8);
    ctx.lineTo(screenX + wdt / 2, groundY);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.moveTo(screenX - wdt * 0.2, groundY - hgt);
    ctx.lineTo(screenX + wdt * 0.05, groundY - hgt * 0.35);
    ctx.lineTo(screenX - wdt * 0.32, groundY - hgt * 0.3);
    ctx.closePath();
    ctx.fill();
  } else if (item.type === SCENERY_SIGN) {
    const hgt = unit * 0.85;
    ctx.fillStyle = '#4a4a55';
    ctx.fillRect(screenX - unit * 0.03, groundY - hgt, unit * 0.06, hgt);
    ctx.fillStyle = '#f2b234';
    ctx.save();
    ctx.translate(screenX, groundY - hgt);
    ctx.rotate(Math.PI / 4);
    const s = unit * 0.21;
    ctx.fillRect(-s / 2, -s / 2, s, s);
    ctx.restore();
    ctx.fillStyle = '#1c1c24';
    ctx.font = `700 ${Math.max(6, Math.round(unit * 0.17))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(item.variant > 0 ? '»' : '«', screenX, groundY - hgt);
  } else if (item.type === SCENERY_TOWER) {
    // A lighthouse far off the right shore.
    const wdt = unit * 0.34;
    const hgt = unit * 1.9;
    ctx.fillStyle = '#f0ead8';
    ctx.fillRect(screenX - wdt / 2, groundY - hgt, wdt, hgt);
    ctx.fillStyle = '#d8443c';
    ctx.fillRect(screenX - wdt / 2, groundY - hgt * 0.78, wdt, hgt * 0.14);
    ctx.fillRect(screenX - wdt / 2, groundY - hgt * 0.42, wdt, hgt * 0.14);
    ctx.fillRect(screenX - wdt * 0.62, groundY - hgt * 1.06, wdt * 1.24, hgt * 0.08);
    ctx.fillStyle = '#ffd94a';
    ctx.fillRect(screenX - wdt * 0.3, groundY - hgt * 1.0, wdt * 0.6, hgt * 0.07);
  } else if (item.type === SCENERY_STAND) {
    // A low grandstand block with a speckled crowd.
    const wdt = unit * 1.15;
    const hgt = unit * 0.62;
    ctx.fillStyle = '#5d4a68';
    ctx.fillRect(screenX - wdt / 2, groundY - hgt, wdt, hgt);
    ctx.fillStyle = '#efe7f5';
    ctx.fillRect(screenX - wdt * 0.56, groundY - hgt * 1.1, wdt * 1.12, hgt * 0.12);
    const dots = 14;
    for (let d = 0; d < dots; d += 1) {
      const fx = ((d * 37 + Math.floor(item.variant * 91)) % 13) / 13;
      const fy = ((d * 53) % 7) / 7;
      ctx.fillStyle = ['#ffd94a', '#ff8a7a', '#9ad1ff', '#f5f2e8'][d % 4];
      ctx.fillRect(screenX - wdt / 2 + fx * wdt * 0.92, groundY - hgt * 0.9 + fy * hgt * 0.7, Math.max(1.5, unit * 0.05), Math.max(1.5, unit * 0.05));
    }
  }
}

/** The start gantry over segment 0: two posts and a chequered banner naming the race. */
function drawGantry(ctx, seg) {
  const p = seg.p1.screen;
  const postH = p.scale * 2350 * (H / 2);
  if (postH < 8) return;
  const leftX = p.x - p.w * 1.14;
  const rightX = p.x + p.w * 1.14;
  ctx.fillStyle = '#2c2c38';
  ctx.fillRect(leftX - postH * 0.045, p.y - postH, postH * 0.09, postH);
  ctx.fillRect(rightX - postH * 0.045, p.y - postH, postH * 0.09, postH);
  ctx.fillStyle = '#f5f2e8';
  ctx.fillRect(leftX, p.y - postH, rightX - leftX, postH * 0.3);
  const sq = (rightX - leftX) / 16;
  ctx.fillStyle = '#15151c';
  for (let i = 0; i < 16; i += 2) ctx.fillRect(leftX + i * sq, p.y - postH, sq, postH * 0.09);
  for (let i = 1; i < 16; i += 2) ctx.fillRect(leftX + i * sq, p.y - postH + postH * 0.21, sq, postH * 0.09);
  if (postH > 30) {
    ctx.fillStyle = '#1c1c24';
    ctx.font = `800 ${Math.round(postH * 0.17)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SLIPSTREAM SHOALS GP', (leftX + rightX) / 2, p.y - postH + postH * 0.155);
  }
}

function drawBackground(ctx, race, playerY) {
  const sky = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  sky.addColorStop(0, '#2e1a5e');
  sky.addColorStop(0.45, '#8e3b6e');
  sky.addColorStop(0.78, '#e2605a');
  sky.addColorStop(1, '#f7b733');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  // The setting sun, low over the sea.
  const sunX = W * 0.68 - race.view.curve * 14;
  const sunY = H * 0.40;
  const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 120);
  glow.addColorStop(0, 'rgba(255, 214, 110, 0.85)');
  glow.addColorStop(1, 'rgba(255, 214, 110, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sunX - 130, sunY - 130, 260, 260);
  ctx.fillStyle = '#ffd66e';
  ctx.beginPath();
  ctx.arc(sunX, sunY, 34, 0, Math.PI * 2);
  ctx.fill();
  // Distant headland, drifting against the curves; nearer dunes against it the other way.
  drawRidge(ctx, -race.view.curve * 26, H * 0.46 + playerY * 0.002, '#5e2a52', 26);
  drawRidge(ctx, -race.view.curve * 52 + 140, H * 0.52 + playerY * 0.004, '#7a3550', 18);
}

function drawRidge(ctx, offsetX, baseY, colour, jag) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(-60, H);
  for (let x = -60; x <= W + 60; x += 60) {
    const y = baseY - Math.abs(Math.sin((x + offsetX) * 0.011)) * jag - Math.sin((x + offsetX) * 0.0037) * jag * 0.7;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(W + 60, H);
  ctx.closePath();
  ctx.fill();
}

/** The whole frame: world first, then the car, then the words. */
export function renderFrame(ctx, race, opts = {}) {
  const track = race.track;
  const p = race.player;
  const baseSegment = findSegment(track, p.position);
  const basePercent = (p.position % SEGMENT_LENGTH) / SEGMENT_LENGTH;
  const playerSegment = findSegment(track, p.position + PLAYER_Z);
  const playerPercent = ((p.position + PLAYER_Z) % SEGMENT_LENGTH) / SEGMENT_LENGTH;
  const playerY = lerp(playerSegment.p1.world.y, playerSegment.p2.world.y, playerPercent);

  drawBackground(ctx, race, playerY);

  // Project the road ahead.
  const segments = track.segments;
  const count = track.segmentCount;
  let maxY = H;
  let x = 0;
  let dx = -(baseSegment.curve * basePercent);
  const drawn = [];
  for (let n = 0; n < DRAW_DISTANCE; n += 1) {
    const seg = segments[(baseSegment.index + n) % count];
    seg.looped = seg.index < baseSegment.index;
    seg.fog = Math.pow(n / DRAW_DISTANCE, 2) * 0.9;
    seg.clip = maxY;
    const camZ = p.position - (seg.looped ? track.length : 0);
    project(seg.p1, p.x * ROAD_WIDTH - x, playerY + CAMERA_HEIGHT, camZ);
    project(seg.p2, p.x * ROAD_WIDTH - x - dx, playerY + CAMERA_HEIGHT, camZ);
    x += dx;
    dx += seg.curve;
    seg.rendered = !(seg.p1.camera.z <= CAMERA_DEPTH || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxY);
    if (seg.rendered) {
      drawSegment(ctx, seg, seg.fog);
      maxY = seg.p1.screen.y;
      drawn.push(seg);
    }
  }

  // Billboards, rivals and particles, far to near so the near ones paint over.
  for (let i = drawn.length - 1; i >= 0; i -= 1) {
    const seg = drawn[i];
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, seg.clip);
    ctx.clip();
    for (const item of seg.scenery) {
      const sx = seg.p1.screen.x + (seg.p1.screen.scale * item.offset * ROAD_WIDTH * W) / 2;
      drawScenery(ctx, item, sx, seg.p1.screen.y, seg.p1.screen.scale);
    }
    if (seg.index === 0) drawGantry(ctx, seg);
    for (const rival of race.rivals) {
      const rz = rival.totalZ % track.length;
      if (Math.floor(rz / SEGMENT_LENGTH) !== seg.index) continue;
      const percent = (rz % SEGMENT_LENGTH) / SEGMENT_LENGTH;
      const scale = lerp(seg.p1.screen.scale, seg.p2.screen.scale, percent);
      const cx = lerp(seg.p1.screen.x, seg.p2.screen.x, percent) + (scale * rival.offset * ROAD_WIDTH * W) / 2;
      const gy = lerp(seg.p1.screen.y, seg.p2.screen.y, percent);
      drawCar(ctx, cx, gy, scale * 660 * W, rival, rival.number, {});
    }
    for (const particle of race.particles) {
      if (Math.floor(particle.z / SEGMENT_LENGTH) !== seg.index) continue;
      const percent = (particle.z % SEGMENT_LENGTH) / SEGMENT_LENGTH;
      const scale = lerp(seg.p1.screen.scale, seg.p2.screen.scale, percent);
      const cx = lerp(seg.p1.screen.x, seg.p2.screen.x, percent) + (scale * particle.offset * ROAD_WIDTH * W) / 2;
      const gy = lerp(seg.p1.screen.y, seg.p2.screen.y, percent);
      const lifeT = particle.age / particle.ttl;
      if (particle.kind === 'smoke') {
        const r = scale * particle.size * W * (0.4 + lifeT * 0.9);
        ctx.fillStyle = `rgba(235, 230, 225, ${0.34 * (1 - lifeT)})`;
        ctx.beginPath();
        ctx.arc(cx, gy - r * 0.7 - lifeT * scale * 500 * H * 0.2, Math.max(0.5, r), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = `rgba(255, 196, 64, ${0.9 * (1 - lifeT)})`;
        const r = Math.max(0.6, scale * particle.size * W * 0.16);
        ctx.fillRect(cx - r, gy - r * 2.2, r * 2, r * 0.7);
      }
    }
    ctx.restore();
  }

  drawPlayerCar(ctx, race);
  drawSpeedStreaks(ctx, race);
  drawHud(ctx, race, opts);
  if (race.state === STATE_TITLE) drawTitle(ctx, race);
  if (race.state === STATE_COUNTDOWN) drawCountdown(ctx, race);
  if (race.state === STATE_FINISHED) drawResults(ctx, race);
}

function drawPlayerCar(ctx, race) {
  const p = race.player;
  const speedPercent = p.speed / (BOOST_REFERENCE);
  const bounce = Math.sin(race.time * 31) * 2.2 * speedPercent + (p.offroad ? Math.sin(race.time * 57) * 3.4 * speedPercent : 0);
  const shakeX = race.shake > 0 ? Math.sin(race.time * 71) * 3 * race.shake : 0;
  const tilt = clamp((race.lastSteer ?? 0) * 0.028 + (p.drifting ? (race.lastSteer ?? 0) * 0.05 : 0), -0.09, 0.09);
  if (p.drifting) {
    // Tyre smoke curling from both rear wheels, on top of the world-space puffs behind the car.
    for (const side of [-1, 1]) {
      for (let puff = 0; puff < 3; puff += 1) {
        const phase = (race.time * 2.4 + puff * 0.37 + (side > 0 ? 0.5 : 0)) % 1;
        const px = W / 2 + shakeX + side * (118 + phase * 46) + Math.sin(race.time * 9 + puff * 2.1) * 4;
        const py = H - 26 - phase * 30;
        ctx.fillStyle = `rgba(238, 233, 228, ${0.30 * (1 - phase)})`;
        ctx.beginPath();
        ctx.arc(px, py, 10 + phase * 22, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  drawCar(ctx, W / 2 + shakeX, H - 18 + bounce, 302, PLAYER_IDENTITY, 1, { tilt });
}

const BOOST_REFERENCE = 12400;

function drawSpeedStreaks(ctx, race) {
  if (race.player.boostTime <= 0) return;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.20)';
  ctx.lineWidth = 2;
  const cx = W / 2;
  const cy = H * 0.52;
  for (let i = 0; i < 10; i += 1) {
    const ang = (i / 10) * Math.PI * 2 + race.time * 3;
    const r0 = 190 + ((race.time * 620 + i * 97) % 130);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0 * 0.62);
    ctx.lineTo(cx + Math.cos(ang) * (r0 + 44), cy + Math.sin(ang) * (r0 + 44) * 0.62);
    ctx.stroke();
  }
}

function panel(ctx, x, y, w, h, alpha = 0.55) {
  ctx.fillStyle = `rgba(14, 10, 24, ${alpha})`;
  roundRect(ctx, x, y, w, h, 12);
  ctx.fill();
}

function text(ctx, str, x, y, size, colour, align = 'left', weight = 700) {
  ctx.fillStyle = colour;
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(str, x, y);
}

function drawHud(ctx, race, opts) {
  const p = race.player;
  if (race.state === STATE_TITLE) return;
  const place = p.finished ? p.finishPosition : playerPosition(race);
  const total = race.rivals.length + 1;

  panel(ctx, 18, 16, 168, 92);
  text(ctx, ordinal(place), 34, 62, 40, '#ffffff');
  text(ctx, `/ ${total}`, 118, 62, 20, '#cbb8d9');
  text(ctx, `LAP ${Math.min(p.lap, RACE_LAPS)} / ${RACE_LAPS}`, 34, 94, 19, '#ffd66e');

  panel(ctx, W - 268, 16, 250, 92);
  text(ctx, `TIME ${formatTime(race.raceTime)}`, W - 34, 48, 21, '#ffffff', 'right');
  // After the flag, the running lap clock is reset; show the final lap instead of 0:00.000.
  const lapNow = race.state === STATE_RACING ? p.lapTime : (p.lapTimes.length > 0 ? p.lapTimes[p.lapTimes.length - 1] : 0);
  text(ctx, `LAP  ${formatTime(lapNow)}`, W - 34, 74, 16, '#cbb8d9', 'right', 600);
  text(ctx, `BEST ${formatTime(p.bestLap)}`, W - 34, 96, 16, '#9ad1ff', 'right', 600);

  // Speed and boost, bottom right.
  panel(ctx, W - 238, H - 118, 220, 100);
  text(ctx, String(toKmh(p.speed)), W - 96, H - 52, 52, '#ffffff', 'right', 800);
  text(ctx, 'km/h', W - 34, H - 52, 17, '#cbb8d9', 'right');
  const meterW = 168;
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  roundRect(ctx, W - 218, H - 40, meterW, 11, 5);
  ctx.fill();
  if (p.boostMeter > 0 || p.boostTime > 0) {
    ctx.fillStyle = p.boostTime > 0 ? '#7fe8da' : '#f2b234';
    roundRect(ctx, W - 218, H - 40, meterW * clamp(p.boostTime > 0 ? p.boostTime / 1.7 : p.boostMeter, 0, 1), 11, 5);
    ctx.fill();
  }
  text(ctx, p.boostTime > 0 ? 'BOOST!' : p.drifting ? 'DRIFT…' : 'BOOST', W - 34, H - 29, 13, p.boostTime > 0 ? '#7fe8da' : '#cbb8d9', 'right');

  // Lap progress strip, bottom left: every car's dot on this lap's road.
  panel(ctx, 18, H - 76, 300, 58);
  const stripX = 38;
  const stripW = 260;
  const stripY = H - 40;
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(stripX, stripY);
  ctx.lineTo(stripX + stripW, stripY);
  ctx.stroke();
  text(ctx, 'LAP PROGRESS', 34, H - 52, 12, '#cbb8d9');
  // Chequered flag at the line.
  for (let r = 0; r < 2; r += 1) for (let c = 0; c < 2; c += 1) {
    ctx.fillStyle = (r + c) % 2 === 0 ? '#15151c' : '#f5f2e8';
    ctx.fillRect(stripX + stripW + 4 + c * 5, stripY - 9 + r * 5, 5, 5);
  }
  const order = runningOrder(race);
  for (const row of order) {
    const frac = (row.distance % race.track.length) / race.track.length;
    const cx = stripX + frac * stripW;
    ctx.fillStyle = row.color;
    ctx.beginPath();
    ctx.arc(cx, stripY, row.isPlayer ? 6 : 4.5, 0, Math.PI * 2);
    ctx.fill();
    if (row.isPlayer) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  if (p.drifting) text(ctx, 'DRIFT!', W / 2, H - 130, 24, '#f2b234', 'center', 800);
  if (opts.muted) text(ctx, 'MUTED (M)', W / 2, 30, 13, '#cbb8d9', 'center', 600);

  if (race.banner !== null) {
    const b = race.banner;
    const fade = b.t < 0.15 ? b.t / 0.15 : b.t > b.ttl - 0.4 ? Math.max(0, (b.ttl - b.t) / 0.4) : 1;
    ctx.globalAlpha = fade;
    panel(ctx, W / 2 - 190, 128, 380, 74, 0.6);
    text(ctx, b.text, W / 2, 178, 38, '#ffd66e', 'center', 800);
    ctx.globalAlpha = 1;
  }
}

function drawCountdown(ctx, race) {
  const count = Math.ceil(race.countdownT);
  const frac = race.countdownT - Math.floor(race.countdownT);
  const scale = 1 + (1 - frac) * 0.25;
  ctx.save();
  ctx.translate(W / 2, H * 0.38);
  ctx.scale(scale, scale);
  text(ctx, String(Math.max(1, count)), 0, 30, 92, '#ffffff', 'center', 800);
  ctx.restore();
  // Three start lights filling in.
  for (let i = 0; i < 3; i += 1) {
    ctx.fillStyle = i < 3 - count + 1 && count >= 1 ? '#ff3b30' : 'rgba(255,255,255,0.18)';
    if (count === 0) ctx.fillStyle = '#3fae6a';
    ctx.beginPath();
    ctx.arc(W / 2 - 44 + i * 44, H * 0.38 - 92, 13, 0, Math.PI * 2);
    ctx.fill();
  }
  text(ctx, 'GET READY', W / 2, H * 0.38 + 84, 20, '#ffd66e', 'center', 700);
}

function drawTitle(ctx, race) {
  const grad = ctx.createLinearGradient(0, 0, 0, H * 0.55);
  grad.addColorStop(0, 'rgba(20, 8, 34, 0.88)');
  grad.addColorStop(1, 'rgba(20, 8, 34, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H * 0.55);
  text(ctx, 'SLIPSTREAM SHOALS', W / 2, 96, 55, '#ffffff', 'center', 800);
  text(ctx, 'G R A N D   P R I X', W / 2, 128, 19, '#ffd66e', 'center', 700);
  text(ctx, 'Three laps of a sunset coast circuit — eight cars, one chequered flag.', W / 2, 162, 17, '#e8dcf5', 'center', 500);

  panel(ctx, W / 2 - 252, 190, 504, 116, 0.62);
  text(ctx, '↑ / W  accelerate        ↓ / S  brake', W / 2, 234, 16.5, '#ffffff', 'center', 600);
  text(ctx, '← → / A D  steer        SHIFT  drift — release to boost', W / 2, 262, 16.5, '#ffffff', 'center', 600);
  text(ctx, 'Teal chevron pads boost you free. P pauses, M mutes.', W / 2, 290, 16.5, '#cbb8d9', 'center', 600);
  if (Math.floor(race.time * 1.6) % 2 === 0) {
    panel(ctx, W / 2 - 148, 322, 296, 42, 0.62);
    text(ctx, 'PRESS ENTER TO RACE', W / 2, 351, 21, '#7fe8da', 'center', 800);
  }
}

function drawResults(ctx, race) {
  const p = race.player;
  panel(ctx, W / 2 - 268, 92, 536, 420, 0.78);
  text(ctx, 'FINISH!', W / 2, 148, 40, '#ffd66e', 'center', 800);
  text(ctx, `${ordinal(p.finishPosition)} of ${race.rivals.length + 1}`, W / 2, 192, 30, '#ffffff', 'center', 800);
  text(ctx, `TOTAL ${formatTime(p.finalTime)}    BEST LAP ${formatTime(p.bestLap)}`, W / 2, 224, 17, '#cbb8d9', 'center', 600);

  // Lap times on the left, the final running order on the right.
  text(ctx, 'YOUR LAPS', W / 2 - 236, 262, 14, '#9ad1ff', 'left', 700);
  p.lapTimes.forEach((lapTime, i) => {
    const isBest = lapTime === p.bestLap;
    text(ctx, `LAP ${i + 1}`, W / 2 - 236, 284 + i * 25, 16, '#ffffff', 'left', 600);
    text(ctx, formatTime(lapTime), W / 2 - 60, 284 + i * 25, 16, isBest ? '#ffd66e' : '#ffffff', 'right', isBest ? 800 : 600);
  });
  text(ctx, 'FINAL ORDER', W / 2 + 24, 262, 14, '#9ad1ff', 'left', 700);
  runningOrder(race).forEach((row, i) => {
    const y = 284 + i * 25;
    ctx.fillStyle = row.color;
    ctx.fillRect(W / 2 + 24, y - 12, 12, 12);
    text(ctx, `${i + 1}. ${row.name}`, W / 2 + 46, y, 16, row.isPlayer ? '#7fe8da' : '#ffffff', 'left', row.isPlayer ? 800 : 600);
  });
  if (Math.floor(race.time * 1.6) % 2 === 0) {
    text(ctx, 'PRESS ENTER TO RACE AGAIN', W / 2, 494, 19, '#7fe8da', 'center', 800);
  }
}
