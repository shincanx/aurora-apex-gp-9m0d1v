// AURORA APEX GP — pseudo-3D segment renderer and procedural art.
//
// The road is a loop of short segments. Each segment knows its curve and
// its height at both ends; projecting a segment means placing its two
// edges relative to a camera that follows the player, then scaling by
// depth. Drawing the projected trapezoids from far to near, clipping
// each against the highest horizon drawn so far, is what makes hills
// occlude the road behind them. Everything standing on the world —
// pines, lamps, billboards, item boxes, rival karts — is a flat drawing
// anchored to a segment and scaled by the same depth factor, so the
// whole scene stays consistent with no textures and no 3D library.
//
// All art is vector shapes drawn here: kart bodies with spoilers and
// helmeted drivers, aurora curtains, parallax ridges, palms, torches.
// A screenshot of this game is therefore a screenshot of this file.

import {
  SEGMENT_LENGTH, RUMBLE, ROAD_WIDTH, CAMERA_HEIGHT, CAMERA_DEPTH,
  DRAW_DISTANCE, clamp, lerp, easeInOut,
} from './tracks.js';

export function buildTrack(track, rng) {
  const segments = [];
  let y = 0;
  const lastY = () => (segments.length === 0 ? 0 : segments[segments.length - 1].p2.world.y);

  function addSegment(curve, nextY) {
    const n = segments.length;
    segments.push({
      index: n,
      curve,
      p1: { world: { x: 0, y: lastY(), z: n * SEGMENT_LENGTH }, camera: {}, screen: {} },
      p2: { world: { x: 0, y: nextY, z: (n + 1) * SEGMENT_LENGTH }, camera: {}, screen: {} },
      sprites: [],
      cars: [],
      itemRow: null,
      boostPad: null,
      obstacle: null,
      oil: null,
      fog: 0,
      clip: 0,
      looped: false,
    });
  }

  // Each authored section becomes enter / hold / leave thirds: curve and
  // height ease in, hold, then ease back out, so bends feel carved
  // rather than hinged.
  for (const sec of track.sections) {
    const startY = y;
    y += sec.hill * 52;
    const enter = Math.floor(sec.count / 3);
    const hold = Math.floor(sec.count / 3);
    const leave = sec.count - enter - hold;
    for (let i = 0; i < enter; i += 1) {
      addSegment(easeInOut(0, sec.curve, i / enter), easeInOut(startY, y, i / sec.count));
    }
    for (let i = 0; i < hold; i += 1) {
      addSegment(sec.curve, easeInOut(startY, y, (enter + i) / sec.count));
    }
    for (let i = 0; i < leave; i += 1) {
      addSegment(easeInOut(sec.curve, 0, i / leave), easeInOut(startY, y, (enter + hold + i) / sec.count));
    }
  }

  // Close the loop smoothly: ease the final heights back to the start
  // height so crossing the line never pops.
  const total = segments.length;
  for (let i = 0; i < 24; i += 1) {
    const seg = segments[total - 24 + i];
    const t = (i + 1) / 24;
    seg.p2.world.y = lerp(seg.p2.world.y, 0, t * t);
    if (i + 1 < 24) segments[total - 23 + i].p1.world.y = seg.p2.world.y;
  }
  segments[0].p1.world.y = 0;

  decorate(track, segments, rng);
  return { segments, trackLength: total * SEGMENT_LENGTH, segmentCount: total };
}

function decorate(track, segments, rng) {
  const total = segments.length;
  let billboardAt = 0;
  for (let n = 0; n < total; n += 1) {
    const seg = segments[n];
    const side = n % 2 === 0 ? -1 : 1;
    // Roadside dressing at staggered depths. Near pieces sit just past
    // the rumble strip; far pieces fill the middle distance.
    if (n % 4 === 0) {
      const kind = track.decor[Math.floor(rng() * track.decor.length)];
      seg.sprites.push({ kind, offset: side * (2.1 + rng() * 1.6), scale: 0.9 + rng() * 0.5, seed: rng() });
    }
    if (n % 7 === 3) {
      const kind = track.decor[Math.floor(rng() * track.decor.length)];
      seg.sprites.push({ kind, offset: -side * (3.4 + rng() * 2.6), scale: 1.2 + rng() * 0.9, seed: rng() });
    }
    if (n % 46 === 20) {
      seg.sprites.push({
        kind: 'billboard', offset: side * 3.1, scale: 1.5,
        text: track.billboards[billboardAt % track.billboards.length], seed: rng(),
      });
      billboardAt += 1;
    }
    if (n % 12 === 6) {
      seg.sprites.push({ kind: track.theme === 'ember' ? 'torch' : 'lamp', offset: side * 1.55, scale: 1, seed: rng() });
    }
    // Item rows: three floating boxes across the road, often enough
    // that a racer who misses one line still finds the next.
    if (n > 40 && n % 44 === 0) {
      seg.itemRow = { taken: [false, false, false], respawn: 0 };
    }
    // Boost pads sit toward the apex of real bends, rewarding the
    // racing line instead of the middle of the road.
    if (n > 60 && n % 88 === 30) {
      seg.boostPad = { x: clamp(seg.curve * 0.16, -0.62, 0.62) };
      segments[(n + 1) % total].boostPad = { x: seg.boostPad.x };
      segments[(n + 2) % total].boostPad = { x: seg.boostPad.x };
    }
    // A lone obstacle now and then: cones on tarmac, fallen rock or a
    // stray shell depending on the circuit.
    if (n > 90 && n % 57 === 25) {
      seg.obstacle = {
        x: (rng() * 1.5 - 0.75),
        kind: track.theme === 'ember' ? 'boulder' : track.theme === 'coral' ? 'shellpile' : 'cone',
        hit: 0,
      };
    }
  }
}

export function findSegment(segments, z) {
  const n = segments.length;
  const index = Math.floor(z / SEGMENT_LENGTH) % n;
  return segments[(index + n) % n];
}

function project(point, cameraX, cameraY, cameraZ, width, height) {
  point.camera.x = (point.world.x || 0) - cameraX;
  point.camera.y = (point.world.y || 0) - cameraY;
  point.camera.z = (point.world.z || 0) - cameraZ;
  const scale = CAMERA_DEPTH / Math.max(1, point.camera.z);
  point.screen.scale = scale;
  point.screen.x = Math.round(width / 2 + (scale * point.camera.x * width) / 2);
  point.screen.y = Math.round(height / 2 - (scale * point.camera.y * height) / 2);
  point.screen.w = Math.round((scale * ROAD_WIDTH * width) / 2);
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

function shade(hex, factor) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(Math.round(((n >> 16) & 255) * factor), 0, 255);
  const g = clamp(Math.round(((n >> 8) & 255) * factor), 0, 255);
  const b = clamp(Math.round((n & 255) * factor), 0, 255);
  return `rgb(${r},${g},${b})`;
}

// ---------------------------------------------------------------- sky

function drawSky(ctx, width, height, track, skyOffset, time) {
  const gradient = ctx.createLinearGradient(0, 0, 0, height * 0.62);
  gradient.addColorStop(0, track.sky[0]);
  gradient.addColorStop(0.55, track.sky[1]);
  gradient.addColorStop(1, track.sky[2]);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = track.ground[1];
  ctx.fillRect(0, height * 0.52, width, height * 0.48);

  if (track.stars) {
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    for (let i = 0; i < 130; i += 1) {
      const sx = ((i * 173.3 - skyOffset * 14) % (width + 40) + width + 40) % (width + 40) - 20;
      const sy = (i * 97.7) % (height * 0.42);
      const twinkle = 0.45 + 0.55 * Math.abs(Math.sin(time * 1.4 + i));
      ctx.globalAlpha = twinkle;
      ctx.fillRect(sx, sy, i % 9 === 0 ? 3 : 2, i % 9 === 0 ? 3 : 2);
    }
    ctx.globalAlpha = 1;
    // A pale moon with a soft halo.
    const moonX = width * 0.82 - (skyOffset * 10) % 60;
    const moonY = height * 0.13;
    const halo = ctx.createRadialGradient(moonX, moonY, 4, moonX, moonY, 90);
    halo.addColorStop(0, 'rgba(230,245,255,0.55)');
    halo.addColorStop(1, 'rgba(230,245,255,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(moonX - 90, moonY - 90, 180, 180);
    ctx.fillStyle = '#eef6ff';
    ctx.beginPath(); ctx.arc(moonX, moonY, 26, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(180,205,230,0.7)';
    ctx.beginPath(); ctx.arc(moonX - 8, moonY - 5, 6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(moonX + 10, moonY + 9, 4, 0, Math.PI * 2); ctx.fill();
  }

  if (track.sun) {
    const sunX = width * 0.78 - (skyOffset * 8) % 50;
    const sunY = height * (track.theme === 'ember' ? 0.34 : 0.16);
    const glow = ctx.createRadialGradient(sunX, sunY, 6, sunX, sunY, 170);
    glow.addColorStop(0, track.theme === 'ember' ? 'rgba(255,140,60,0.75)' : 'rgba(255,244,180,0.8)');
    glow.addColorStop(1, 'rgba(255,200,120,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sunX - 170, sunY - 170, 340, 340);
    ctx.fillStyle = track.sun;
    ctx.beginPath(); ctx.arc(sunX, sunY, track.theme === 'ember' ? 44 : 34, 0, Math.PI * 2); ctx.fill();
  }

  if (track.aurora) drawAurora(ctx, width, height, skyOffset, time);
  drawRidge(ctx, width, height, track.mountainFar, height * 0.52, 92, skyOffset * 26, 7);
  drawRidge(ctx, width, height, track.mountainNear, height * 0.56, 64, skyOffset * 52, 11);
  if (track.theme === 'ember') drawVolcano(ctx, width, height, skyOffset, time);
  if (track.theme === 'coral') drawLagoon(ctx, width, height, skyOffset, time);
}

function drawAurora(ctx, width, height, skyOffset, time) {
  // Three translucent curtains, each a sine ribbon with vertical rays.
  const bands = [
    { y: 0.10, amp: 34, colour: 'rgba(64,255,178,', alpha: 0.34, speed: 0.22 },
    { y: 0.17, amp: 46, colour: 'rgba(80,200,255,', alpha: 0.24, speed: 0.16 },
    { y: 0.06, amp: 26, colour: 'rgba(196,120,255,', alpha: 0.20, speed: 0.3 },
  ];
  for (const band of bands) {
    ctx.beginPath();
    for (let x = -20; x <= width + 20; x += 14) {
      const wave = Math.sin(x * 0.006 + time * band.speed + skyOffset * 0.4)
        + 0.55 * Math.sin(x * 0.013 - time * band.speed * 1.7);
      const y = height * band.y + wave * band.amp;
      if (x === -20) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    for (let x = width + 20; x >= -20; x -= 14) {
      const wave = Math.sin(x * 0.006 + time * band.speed + skyOffset * 0.4)
        + 0.55 * Math.sin(x * 0.013 - time * band.speed * 1.7);
      ctx.lineTo(x, height * band.y + wave * band.amp + height * 0.16);
    }
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, height * band.y - 30, 0, height * band.y + height * 0.2);
    grad.addColorStop(0, `${band.colour}${band.alpha})`);
    grad.addColorStop(1, `${band.colour}0)`);
    ctx.fillStyle = grad;
    ctx.fill();
  }
}

function drawRidge(ctx, width, height, colour, baseY, amp, offset, seed) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(-10, baseY + 4);
  const step = 92;
  for (let x = -10; x <= width + step; x += step) {
    const world = x + offset;
    const peak = Math.abs(Math.sin(world * 0.006 + seed)) * amp
      + Math.abs(Math.sin(world * 0.0023 + seed * 2)) * amp * 0.6;
    ctx.lineTo(x, baseY - peak);
    ctx.lineTo(x + step / 2, baseY - peak * 0.55);
  }
  ctx.lineTo(width + 10, baseY + 4);
  ctx.closePath();
  ctx.fill();
}

function drawVolcano(ctx, width, height, skyOffset, time) {
  const cx = width * 0.24 - (skyOffset * 18) % 70;
  const baseY = height * 0.56;
  const topY = height * 0.2;
  ctx.fillStyle = '#2c1424';
  ctx.beginPath();
  ctx.moveTo(cx - width * 0.17, baseY);
  ctx.lineTo(cx - 34, topY);
  ctx.lineTo(cx + 34, topY);
  ctx.lineTo(cx + width * 0.17, baseY);
  ctx.closePath();
  ctx.fill();
  // Lava seams breathing down the cone.
  ctx.strokeStyle = `rgba(255,${110 + Math.round(40 * Math.sin(time * 2))},40,0.9)`;
  ctx.lineWidth = 4;
  for (const dx of [-16, 0, 18]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx, topY + 4);
    ctx.quadraticCurveTo(cx + dx * 2.6, (topY + baseY) / 2, cx + dx * 4.4, baseY - 6);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,170,70,0.95)';
  ctx.beginPath();
  ctx.ellipse(cx, topY, 36, 8, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawLagoon(ctx, width, height, skyOffset, time) {
  // A strip of glittering sea behind the sand, plus distant islets.
  const y = height * 0.5;
  const grad = ctx.createLinearGradient(0, y, 0, y + height * 0.08);
  grad.addColorStop(0, '#37c8d8');
  grad.addColorStop(1, '#8fe8ef');
  ctx.fillStyle = grad;
  ctx.fillRect(0, y, width, height * 0.075);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (let i = 0; i < 46; i += 1) {
    const sx = ((i * 211.7 - skyOffset * 30 + Math.sin(time * 2 + i) * 6) % (width + 30) + width + 30) % (width + 30);
    ctx.fillRect(sx, y + 4 + (i * 37) % (height * 0.06), 12 + (i % 4) * 5, 2);
  }
  ctx.fillStyle = '#3f9db8';
  for (const [fx, w] of [[0.16, 120], [0.62, 170], [0.9, 90]]) {
    const cx = width * fx - (skyOffset * 16) % 60;
    ctx.beginPath();
    ctx.ellipse(cx, y + 2, w, 13, 0, Math.PI, 0);
    ctx.fill();
  }
}

// ------------------------------------------------------------- sprites

function drawSprite(ctx, kind, x, y, w, track, time, seed, text) {
  const h = w;
  ctx.save();
  ctx.translate(x, y);
  if (kind === 'pine') {
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.ellipse(0, 0, w * 0.34, w * 0.07, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#4a3220';
    ctx.fillRect(-w * 0.035, -h * 0.22, w * 0.07, h * 0.22);
    const greens = ['#123f34', '#17503f', '#1d6449'];
    for (let i = 0; i < 3; i += 1) {
      const tierW = w * (0.62 - i * 0.15);
      const tierY = -h * (0.18 + i * 0.24);
      ctx.fillStyle = greens[i];
      ctx.beginPath();
      ctx.moveTo(-tierW / 2, tierY);
      ctx.lineTo(0, tierY - h * 0.42);
      ctx.lineTo(tierW / 2, tierY);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(240,250,255,0.85)';
      ctx.beginPath();
      ctx.moveTo(-tierW * 0.2, tierY - h * 0.27);
      ctx.lineTo(0, tierY - h * 0.42);
      ctx.lineTo(tierW * 0.2, tierY - h * 0.27);
      ctx.closePath();
      ctx.fill();
    }
  } else if (kind === 'palm') {
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath(); ctx.ellipse(w * 0.1, 0, w * 0.36, w * 0.06, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#8a6238';
    ctx.lineWidth = Math.max(2, w * 0.06);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(w * 0.1, -h * 0.5, w * 0.24, -h * 0.86);
    ctx.stroke();
    ctx.strokeStyle = '#1f9d63';
    ctx.lineWidth = Math.max(2, w * 0.045);
    for (let i = 0; i < 7; i += 1) {
      const angle = Math.PI * (0.08 + i * 0.14) + Math.sin(time * 1.6 + seed * 9 + i) * 0.04;
      ctx.beginPath();
      ctx.moveTo(w * 0.24, -h * 0.86);
      ctx.quadraticCurveTo(
        w * 0.24 + Math.cos(angle) * w * 0.42, -h * 0.86 - Math.sin(angle) * h * 0.3,
        w * 0.24 + Math.cos(angle) * w * 0.62, -h * 0.86 - Math.sin(angle) * h * 0.16 + h * 0.14,
      );
      ctx.stroke();
    }
    ctx.fillStyle = '#6b4a26';
    ctx.beginPath(); ctx.arc(w * 0.2, -h * 0.82, w * 0.055, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(w * 0.29, -h * 0.8, w * 0.05, 0, Math.PI * 2); ctx.fill();
  } else if (kind === 'lamp' || kind === 'torch') {
    const flame = kind === 'torch';
    ctx.fillStyle = flame ? '#3a2a20' : '#22304a';
    ctx.fillRect(-w * 0.03, -h * 0.92, w * 0.06, h * 0.92);
    ctx.fillRect(-w * 0.16, -h * 0.95, w * 0.32, h * 0.05);
    const glowColour = flame ? '255,150,50' : (track.theme === 'coral' ? '255,250,210' : '160,230,255');
    const flicker = flame ? 0.8 + 0.2 * Math.sin(time * 11 + seed * 40) : 1;
    const glow = ctx.createRadialGradient(0, -h * 0.88, 2, 0, -h * 0.88, w * 0.34 * flicker);
    glow.addColorStop(0, `rgba(${glowColour},0.55)`);
    glow.addColorStop(1, `rgba(${glowColour},0)`);
    ctx.fillStyle = glow;
    ctx.fillRect(-w * 0.34, -h * 1.22, w * 0.68, w * 0.68);
    ctx.fillStyle = flame ? '#ffb347' : '#eaf7ff';
    ctx.beginPath();
    ctx.ellipse(0, -h * 0.88, w * 0.07, h * (flame ? 0.13 * flicker : 0.07), 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'billboard') {
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.ellipse(0, 0, w * 0.5, w * 0.06, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2b3348';
    ctx.fillRect(-w * 0.36, -h * 0.55, w * 0.07, h * 0.55);
    ctx.fillRect(w * 0.29, -h * 0.55, w * 0.07, h * 0.55);
    const boardGrad = ctx.createLinearGradient(0, -h * 1.05, 0, -h * 0.5);
    boardGrad.addColorStop(0, '#14264a');
    boardGrad.addColorStop(1, shade(track.accent2.startsWith('#') ? track.accent2 : '#b06ee8', 0.72));
    ctx.fillStyle = boardGrad;
    roundRect(ctx, -w * 0.62, -h * 1.06, w * 1.24, h * 0.56, w * 0.05);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = Math.max(2, w * 0.025);
    roundRect(ctx, -w * 0.62, -h * 1.06, w * 1.24, h * 0.56, w * 0.05);
    ctx.stroke();
    if (w > 46 && text) {
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.round(w * 0.17)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 4;
      ctx.fillText(text, 0, -h * 0.78, w * 1.14);
      ctx.shadowBlur = 0;
    }
  } else if (kind === 'rock' || kind === 'obsidian') {
    ctx.fillStyle = kind === 'obsidian' ? '#241a2e' : '#5d6b7d';
    ctx.beginPath();
    ctx.moveTo(-w * 0.4, 0);
    ctx.lineTo(-w * 0.18, -h * 0.52);
    ctx.lineTo(w * 0.08, -h * 0.78);
    ctx.lineTo(w * 0.34, -h * 0.34);
    ctx.lineTo(w * 0.42, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = kind === 'obsidian' ? 'rgba(255,140,60,0.5)' : 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.moveTo(-w * 0.18, -h * 0.52);
    ctx.lineTo(w * 0.08, -h * 0.78);
    ctx.lineTo(w * 0.16, -h * 0.4);
    ctx.lineTo(-w * 0.04, -h * 0.3);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'umbrella') {
    ctx.strokeStyle = '#7a5a34';
    ctx.lineWidth = Math.max(2, w * 0.04);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(w * 0.08, -h * 0.72); ctx.stroke();
    for (let i = 0; i < 6; i += 1) {
      ctx.fillStyle = i % 2 ? '#ff5d73' : '#ffffff';
      ctx.beginPath();
      ctx.moveTo(w * 0.08, -h * 0.78);
      ctx.arc(w * 0.08, -h * 0.72, w * 0.55, Math.PI + (i * Math.PI) / 6, Math.PI + ((i + 1) * Math.PI) / 6);
      ctx.closePath();
      ctx.fill();
    }
  } else if (kind === 'shell' || kind === 'shellpile') {
    ctx.fillStyle = '#ffb7c5';
    ctx.beginPath();
    ctx.arc(0, -h * 0.1, w * 0.3, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#e87a95';
    ctx.lineWidth = Math.max(1.5, w * 0.03);
    for (let i = -2; i <= 2; i += 1) {
      ctx.beginPath();
      ctx.moveTo(0, -h * 0.1);
      ctx.lineTo(i * w * 0.13, -h * 0.38);
      ctx.stroke();
    }
  } else if (kind === 'cone') {
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(0, 0, w * 0.3, w * 0.06, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f6542e';
    ctx.beginPath();
    ctx.moveTo(-w * 0.26, 0); ctx.lineTo(0, -h * 0.72); ctx.lineTo(w * 0.26, 0);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-w * 0.15, -h * 0.3); ctx.lineTo(w * 0.15, -h * 0.3);
    ctx.lineTo(w * 0.1, -h * 0.48); ctx.lineTo(-w * 0.1, -h * 0.48);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c93c1c';
    ctx.fillRect(-w * 0.34, -h * 0.05, w * 0.68, h * 0.05);
  } else if (kind === 'boulder') {
    ctx.fillStyle = '#3d2b33';
    ctx.beginPath();
    ctx.arc(0, -h * 0.26, w * 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,130,50,0.85)';
    ctx.lineWidth = Math.max(1.5, w * 0.035);
    ctx.beginPath();
    ctx.moveTo(-w * 0.2, -h * 0.44);
    ctx.lineTo(-w * 0.02, -h * 0.26);
    ctx.lineTo(w * 0.16, -h * 0.36);
    ctx.stroke();
  }
  ctx.restore();
}

export function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

// ---------------------------------------------------------------- kart

// Rear three-quarter kart, drawn around (x, y) = ground contact centre,
// w = full width. `opts` carries the life: steering lean, drift angle,
// flame tier, shield bubble, comet sparkle, spin, brake lights, name.
export function drawKart(ctx, x, y, w, racer, opts = {}) {
  const h = w * 0.78;
  const lean = (opts.steer || 0) * w * 0.05;
  const driftAngle = (opts.drift || 0) * 0.34;
  const bounce = opts.bounce || 0;
  ctx.save();
  ctx.translate(x, y + bounce);
  // Contact shadow first, unrotated, so the kart always sits on ground.
  ctx.fillStyle = 'rgba(0,0,0,0.34)';
  ctx.beginPath();
  ctx.ellipse(0, -h * 0.015, w * 0.52, h * 0.085, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.rotate(driftAngle);
  ctx.translate(lean, 0);

  const body = racer.body;
  const dark = shade(body, 0.62);
  const light = shade(body, 1.28);

  // Exhaust flames behind everything else.
  if (opts.flame) {
    const tier = opts.flame;
    const flicker = 0.85 + 0.3 * Math.sin((opts.time || 0) * 42 + x);
    for (const side of [-1, 1]) {
      const fx = side * w * 0.3;
      const fy = -h * 0.16;
      const len = h * (tier > 1 ? 0.62 : 0.44) * flicker;
      const grad = ctx.createLinearGradient(fx, fy, fx, fy + len);
      grad.addColorStop(0, tier > 1 ? '#fff3b0' : '#c8f4ff');
      grad.addColorStop(0.35, tier > 1 ? '#ff9a3c' : '#3ec6ff');
      grad.addColorStop(1, tier > 1 ? 'rgba(246,84,46,0)' : 'rgba(62,120,255,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(fx - w * 0.075, fy);
      ctx.lineTo(fx + w * 0.075, fy);
      ctx.lineTo(fx + (opts.drift || 0) * w * 0.1, fy + len);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Rear tyres, fat and dark with coloured rims.
  for (const side of [-1, 1]) {
    const tx = side * w * 0.4;
    ctx.fillStyle = '#14161c';
    roundRect(ctx, tx - w * 0.11, -h * 0.34, w * 0.22, h * 0.34, w * 0.07);
    ctx.fill();
    ctx.fillStyle = '#2c303c';
    roundRect(ctx, tx - w * 0.075, -h * 0.3, w * 0.15, h * 0.26, w * 0.05);
    ctx.fill();
    ctx.fillStyle = racer.trim;
    ctx.beginPath();
    ctx.arc(tx, -h * 0.17, w * 0.045, 0, Math.PI * 2);
    ctx.fill();
  }
  // Front tyres peeking out, turned with steering.
  for (const side of [-1, 1]) {
    const tx = side * w * 0.34 + (opts.steer || 0) * w * 0.03;
    ctx.fillStyle = '#14161c';
    roundRect(ctx, tx - w * 0.07, -h * 0.46, w * 0.14, h * 0.2, w * 0.05);
    ctx.fill();
  }

  // Chassis: a sculpted rear body with side pods and a centre stripe.
  const bodyGrad = ctx.createLinearGradient(0, -h * 0.62, 0, -h * 0.08);
  bodyGrad.addColorStop(0, light);
  bodyGrad.addColorStop(0.55, body);
  bodyGrad.addColorStop(1, dark);
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(-w * 0.42, -h * 0.1);
  ctx.quadraticCurveTo(-w * 0.46, -h * 0.42, -w * 0.3, -h * 0.5);
  ctx.lineTo(-w * 0.16, -h * 0.56);
  ctx.lineTo(w * 0.16, -h * 0.56);
  ctx.lineTo(w * 0.3, -h * 0.5);
  ctx.quadraticCurveTo(w * 0.46, -h * 0.42, w * 0.42, -h * 0.1);
  ctx.quadraticCurveTo(0, -h * 0.02, -w * 0.42, -h * 0.1);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = racer.trim;
  ctx.beginPath();
  ctx.moveTo(-w * 0.07, -h * 0.56);
  ctx.lineTo(w * 0.07, -h * 0.56);
  ctx.lineTo(w * 0.1, -h * 0.12);
  ctx.lineTo(-w * 0.1, -h * 0.12);
  ctx.closePath();
  ctx.fill();
  // Side-pod intakes.
  ctx.fillStyle = 'rgba(10,14,24,0.55)';
  for (const side of [-1, 1]) {
    roundRect(ctx, side * w * 0.3 - w * 0.07, -h * 0.42, w * 0.14, h * 0.14, w * 0.04);
    ctx.fill();
  }
  // Brake lights.
  ctx.fillStyle = opts.brake ? '#ff2e4d' : '#8e2438';
  for (const side of [-1, 1]) {
    roundRect(ctx, side * w * 0.26 - w * 0.07, -h * 0.24, w * 0.14, h * 0.055, w * 0.02);
    ctx.fill();
  }
  // Exhaust pipes.
  ctx.fillStyle = '#9aa4b5';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(side * w * 0.3, -h * 0.15, w * 0.055, h * 0.045, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#22262f';
    ctx.beginPath();
    ctx.ellipse(side * w * 0.3, -h * 0.15, w * 0.032, h * 0.027, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#9aa4b5';
  }

  // Spoiler on two struts, wider than the body.
  ctx.fillStyle = dark;
  ctx.fillRect(-w * 0.2, -h * 0.72, w * 0.05, h * 0.2);
  ctx.fillRect(w * 0.15, -h * 0.72, w * 0.05, h * 0.2);
  const wingGrad = ctx.createLinearGradient(-w * 0.48, 0, w * 0.48, 0);
  wingGrad.addColorStop(0, dark);
  wingGrad.addColorStop(0.5, body);
  wingGrad.addColorStop(1, dark);
  ctx.fillStyle = wingGrad;
  roundRect(ctx, -w * 0.48, -h * 0.82, w * 0.96, h * 0.14, w * 0.04);
  ctx.fill();
  ctx.fillStyle = racer.trim;
  ctx.fillRect(-w * 0.48, -h * 0.735, w * 0.96, h * 0.034);
  for (const side of [-1, 1]) {
    ctx.fillStyle = dark;
    roundRect(ctx, side * w * 0.48 - w * 0.03, -h * 0.88, w * 0.06, h * 0.2, w * 0.02);
    ctx.fill();
  }

  // Driver: shoulders, arms to the wheel, helmet with a centre stripe
  // and a glossy visor band seen from behind-side.
  ctx.fillStyle = shade(racer.helmet, 0.8);
  ctx.beginPath();
  ctx.ellipse(0, -h * 0.56, w * 0.19, h * 0.17, 0, Math.PI, 0);
  ctx.fill();
  ctx.strokeStyle = shade(racer.helmet, 0.8);
  ctx.lineWidth = Math.max(2, w * 0.055);
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * w * 0.15, -h * 0.6);
    ctx.quadraticCurveTo(side * w * 0.24, -h * 0.52, side * w * 0.13, -h * 0.46);
    ctx.stroke();
  }
  const helmetGrad = ctx.createRadialGradient(-w * 0.06, -h * 0.92, w * 0.04, 0, -h * 0.8, w * 0.24);
  helmetGrad.addColorStop(0, shade(racer.helmet, 1.7));
  helmetGrad.addColorStop(0.6, racer.helmet);
  helmetGrad.addColorStop(1, shade(racer.helmet, 0.6));
  ctx.fillStyle = helmetGrad;
  ctx.beginPath();
  ctx.arc(0, -h * 0.79, w * 0.155, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = racer.trim;
  ctx.beginPath();
  ctx.ellipse(0, -h * 0.86, w * 0.032, h * 0.11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.beginPath();
  ctx.ellipse(-w * 0.08, -h * 0.9, w * 0.045, h * 0.06, -0.5, 0, Math.PI * 2);
  ctx.fill();

  // Bubble shield: a soap film sphere with two specular arcs.
  if (opts.shield) {
    const pulse = 1 + 0.03 * Math.sin((opts.time || 0) * 6);
    ctx.strokeStyle = 'rgba(140,225,255,0.9)';
    ctx.lineWidth = Math.max(2, w * 0.02);
    ctx.fillStyle = 'rgba(120,210,255,0.14)';
    ctx.beginPath();
    ctx.arc(0, -h * 0.44, w * 0.56 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(0, -h * 0.44, w * 0.48 * pulse, Math.PI * 1.05, Math.PI * 1.45);
    ctx.stroke();
  }
  // Comet star: golden aura and orbiting sparkles.
  if (opts.star) {
    const glow = ctx.createRadialGradient(0, -h * 0.44, w * 0.1, 0, -h * 0.44, w * 0.72);
    glow.addColorStop(0, 'rgba(255,233,94,0.4)');
    glow.addColorStop(1, 'rgba(255,233,94,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(-w * 0.72, -h * 1.16, w * 1.44, w * 1.44);
    ctx.fillStyle = '#ffe95e';
    for (let i = 0; i < 6; i += 1) {
      const a = (opts.time || 0) * 5 + (i * Math.PI) / 3;
      const sx = Math.cos(a) * w * 0.5;
      const sy = -h * 0.44 + Math.sin(a) * h * 0.42;
      drawStar(ctx, sx, sy, w * 0.055);
    }
  }
  ctx.restore();

  // Name plate above rival karts, small but legible in screenshots.
  if (opts.name && w > 70 && w < 340) {
    ctx.save();
    ctx.font = `800 ${Math.min(19, Math.max(11, Math.round(w * 0.11)))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    const label = opts.name;
    const tw = ctx.measureText(label).width + 14;
    ctx.fillStyle = 'rgba(8,12,24,0.62)';
    roundRect(ctx, x - tw / 2, y - h * 1.14 - 16, tw, 19, 9);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y - h * 1.14 - 6);
    ctx.restore();
  }
}

export function drawStar(ctx, x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const radius = i % 2 === 0 ? r : r * 0.45;
    const px = x + Math.cos(angle) * radius;
    const py = y + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

// Floating item box: a translucent cube with a glowing question mark,
// bobbing and slowly spinning. Unmistakable at any distance.
export function drawItemBox(ctx, x, y, w, time, seed = 0) {
  const bob = Math.sin(time * 3 + seed * 7) * w * 0.08;
  const squash = 0.82 + 0.18 * Math.cos(time * 2.4 + seed * 5);
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(0, w * 0.52 - bob, w * 0.4, w * 0.08, 0, 0, Math.PI * 2);
  ctx.fill();
  const grad = ctx.createLinearGradient(0, -w * 0.5, 0, w * 0.5);
  grad.addColorStop(0, 'rgba(140,240,255,0.92)');
  grad.addColorStop(0.5, 'rgba(64,180,255,0.82)');
  grad.addColorStop(1, 'rgba(150,90,255,0.88)');
  ctx.fillStyle = grad;
  roundRect(ctx, -w * 0.5 * squash, -w * 0.5, w * squash, w, w * 0.16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = Math.max(2, w * 0.05);
  roundRect(ctx, -w * 0.5 * squash, -w * 0.5, w * squash, w, w * 0.16);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 ${Math.round(w * 0.72)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(20,60,160,0.8)';
  ctx.shadowBlur = w * 0.12;
  ctx.fillText('?', 0, w * 0.03);
  ctx.restore();
}

// -------------------------------------------------------------- scene

// Render one frame of the world. `game` is the state object owned by
// main.js; this function only reads it. Returns the base segment so the
// caller can reuse it for physics-adjacent queries.
export function drawScene(ctx, width, height, game) {
  const { track, built, playerX, time } = game;
  // game.position is the player kart's distance; the camera rides a
  // fixed step behind it so rivals ahead are framed, not looming.
  const rawPosition = game.position - CAMERA_HEIGHT * CAMERA_DEPTH;
  const position = ((rawPosition % built.trackLength) + built.trackLength) % built.trackLength;
  const segments = built.segments;
  const trackLength = built.trackLength;
  const baseSegment = findSegment(segments, position);
  const basePercent = (position % SEGMENT_LENGTH) / SEGMENT_LENGTH;
  const playerSegment = findSegment(segments, position + CAMERA_HEIGHT * CAMERA_DEPTH);
  const playerPercent = ((position + CAMERA_HEIGHT * CAMERA_DEPTH) % SEGMENT_LENGTH) / SEGMENT_LENGTH;
  const playerY = lerp(playerSegment.p1.world.y, playerSegment.p2.world.y, playerPercent);
  const maxY = height;
  let x = 0;
  let dx = -(baseSegment.curve * basePercent);

  drawSky(ctx, width, height, track, game.skyOffset, time);

  const shakeX = game.shake ? (Math.random() - 0.5) * game.shake : 0;
  const shakeY = game.shake ? (Math.random() - 0.5) * game.shake * 0.6 : 0;
  ctx.save();
  ctx.translate(shakeX, shakeY);

  // Project every visible segment, accumulating curve offset so the
  // road bends away from the camera exactly as authored.
  for (let n = 0; n < DRAW_DISTANCE; n += 1) {
    const segment = segments[(baseSegment.index + n) % segments.length];
    segment.looped = segment.index < baseSegment.index;
    segment.fog = Math.pow(n / DRAW_DISTANCE, 2) * 0.92;
    segment.clip = maxY;
    const loopZ = segment.looped ? trackLength : 0;
    project(segment.p1, playerX * ROAD_WIDTH - x, playerY + CAMERA_HEIGHT, position - loopZ, width, height);
    project(segment.p2, playerX * ROAD_WIDTH - x - dx, playerY + CAMERA_HEIGHT, position - loopZ, width, height);
    x += dx;
    dx += segment.curve;
  }

  // Paint near to far, tracking the highest screen line painted so
  // far (clipY). A segment is skipped when it falls behind the camera,
  // is back-facing over a crest, or lies entirely below that line —
  // which is exactly how a hill hides the road behind it. Each
  // segment remembers the clip line from before it was painted so its
  // sprites can be clipped against the same horizon later.
  let clipY = height;
  for (let n = 1; n < DRAW_DISTANCE; n += 1) {
    const segment = segments[(baseSegment.index + n) % segments.length];
    const p1 = segment.p1;
    const p2 = segment.p2;
    segment.clip = clipY;
    if (p1.camera.z <= CAMERA_DEPTH || p2.screen.y >= p1.screen.y || p2.screen.y >= clipY) {
      continue;
    }
    drawSegment(ctx, width, track, segment, clipY, time);
    clipY = p1.screen.y;
  }

  // Sprites and rival karts, far to near, clipped by the hill line of
  // their own segment so nothing floats over a crest.
  for (let n = DRAW_DISTANCE - 1; n > 0; n -= 1) {
    const segment = segments[(baseSegment.index + n) % segments.length];
    const scale = segment.p1.screen.scale;
    if (!scale || segment.p1.camera.z <= CAMERA_DEPTH) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, segment.clip);
    ctx.clip();

    for (const sprite of segment.sprites) {
      const spriteScale = scale * sprite.scale;
      const sx = segment.p1.screen.x + (spriteScale * sprite.offset * ROAD_WIDTH * width) / 2;
      const sw = spriteScale * ROAD_WIDTH * width * 0.17;
      if (sx < -sw || sx > width + sw || sw < 3) continue;
      drawSprite(ctx, sprite.kind, sx, segment.p1.screen.y, sw, track, time, sprite.seed, sprite.text);
    }

    if (segment.itemRow) {
      const offsets = [-0.55, 0, 0.55];
      for (let i = 0; i < 3; i += 1) {
        if (segment.itemRow.taken[i]) continue;
        const bx = segment.p1.screen.x + (scale * offsets[i] * ROAD_WIDTH * width) / 2;
        const bw = scale * ROAD_WIDTH * width * 0.10;
        if (bw < 4) continue;
        drawItemBox(ctx, bx, segment.p1.screen.y - bw * 0.72, bw, time, segment.index + i);
      }
    }

    if (segment.obstacle) {
      const ox = segment.p1.screen.x + (scale * segment.obstacle.x * ROAD_WIDTH * width) / 2;
      const ow = scale * ROAD_WIDTH * width * 0.09;
      if (ow >= 4) drawSprite(ctx, segment.obstacle.kind, ox, segment.p1.screen.y, ow, track, time, 0.3);
    }

    for (const car of segment.cars) {
      const percent = ((car.z % SEGMENT_LENGTH) / SEGMENT_LENGTH);
      const carScale = lerp(segment.p1.screen.scale, segment.p2.screen.scale, percent);
      const carX = lerp(segment.p1.screen.x, segment.p2.screen.x, percent)
        + (carScale * car.offset * ROAD_WIDTH * width) / 2;
      const carY = lerp(segment.p1.screen.y, segment.p2.screen.y, percent);
      const carW = carScale * ROAD_WIDTH * width * 0.21;
      if (carW < 5 || carX < -carW || carX > width + carW) continue;
      drawKart(ctx, carX, carY, carW, car.racer, {
        steer: car.steerVisual || 0,
        drift: car.driftVisual || 0,
        flame: car.boostTimer > 0 ? 2 : (car.driftCharge > 0.45 ? 1 : 0),
        shield: car.shieldTimer > 0,
        star: car.starTimer > 0,
        brake: car.braking,
        time,
        bounce: Math.sin(time * 18 + car.index * 2.4) * carW * 0.008 * (car.speed / 11200),
        name: carW > 90 ? car.racer.name : null,
      });
    }
    ctx.restore();
  }

  // Projectiles (seeker rockets) fly above the road plane.
  for (const rocket of game.rockets || []) {
    const rel = rocket.z - position;
    if (rel < 0 || rel > SEGMENT_LENGTH * DRAW_DISTANCE) continue;
    const seg = findSegment(segments, rocket.z);
    const scale = seg.p1.screen.scale;
    if (!scale) continue;
    const rx = seg.p1.screen.x + (scale * rocket.offset * ROAD_WIDTH * width) / 2;
    const ry = seg.p1.screen.y - scale * height * 0.55;
    const rw = Math.max(10, scale * ROAD_WIDTH * width * 0.13);
    drawRocket(ctx, rx, ry, rw, time);
  }

  ctx.restore();
  return baseSegment;
}

function drawSegment(ctx, width, track, segment, clipY, time) {
  const p1 = segment.p1.screen;
  const p2 = segment.p2.screen;
  const band = Math.floor(segment.index / RUMBLE) % 2;
  const ground = track.ground[band];
  const road = track.road[band];
  const rumble = track.rumble[band];
  const r1 = p1.w / 5.2;
  const r2 = p2.w / 5.2;
  const lane1 = p1.w / 34;
  const lane2 = p2.w / 34;

  ctx.fillStyle = ground;
  ctx.fillRect(0, p2.y, width, p1.y - p2.y);
  // Subtle ground texture stripes on snow, ash and sand alike.
  if (band === 0 && p1.y - p2.y > 3) {
    ctx.fillStyle = 'rgba(255,255,255,0.045)';
    ctx.fillRect(0, p2.y, width, Math.max(1, (p1.y - p2.y) * 0.24));
  }
  polygon(ctx, p1.x - p1.w - r1, p1.y, p1.x - p1.w, p1.y, p2.x - p2.w, p2.y, p2.x - p2.w - r2, p2.y, rumble);
  polygon(ctx, p1.x + p1.w + r1, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x + p2.w + r2, p2.y, rumble);
  polygon(ctx, p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y, road);

  // Boost pad: glowing chevrons that pulse toward the driver.
  if (segment.boostPad) {
    const padX1 = p1.x + segment.boostPad.x * p1.w;
    const padX2 = p2.x + segment.boostPad.x * p2.w;
    const padW1 = p1.w * 0.34;
    const padW2 = p2.w * 0.34;
    const pulse = 0.65 + 0.35 * Math.sin(time * 9 - segment.index * 0.7);
    ctx.fillStyle = `rgba(64,224,255,${0.5 * pulse})`;
    polygon(ctx, padX1 - padW1, p1.y, padX1 + padW1, p1.y, padX2 + padW2, p2.y, padX2 - padW2, p2.y, ctx.fillStyle);
    ctx.fillStyle = `rgba(255,255,255,${0.75 * pulse})`;
    polygon(ctx, padX1 - padW1 * 0.55, p1.y, padX1, p1.y - (p1.y - p2.y) * 0.55,
      padX1 + padW1 * 0.55, p1.y, padX1, p1.y, ctx.fillStyle);
  }

  // Oil slick: a dark glossy ellipse with a rainbow sheen edge.
  if (segment.oil) {
    const oilX = p1.x + segment.oil.x * p1.w;
    ctx.fillStyle = 'rgba(16,18,28,0.88)';
    ctx.beginPath();
    ctx.ellipse(oilX, p1.y - (p1.y - p2.y) * 0.4, p1.w * 0.3, Math.max(2, (p1.y - p2.y) * 0.55), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(150,120,255,0.55)';
    ctx.lineWidth = Math.max(1, p1.w * 0.012);
    ctx.stroke();
  }

  // Start / finish line: a checker band across the full road width.
  if (segment.index === 0 || segment.index === 1) {
    const cells = 10;
    for (let i = 0; i < cells; i += 1) {
      const t1 = -1 + (i * 2) / cells;
      const t2 = -1 + ((i + 1) * 2) / cells;
      const colour = (i + segment.index) % 2 ? '#10131c' : '#f6f8ff';
      polygon(ctx,
        p1.x + t1 * p1.w, p1.y, p1.x + t2 * p1.w, p1.y,
        p2.x + t2 * p2.w, p2.y, p2.x + t1 * p2.w, p2.y, colour);
    }
  } else if (band === 0) {
    // Lane dashes at thirds.
    for (const t of [-0.34, 0.34]) {
      polygon(ctx,
        p1.x + t * p1.w - lane1, p1.y, p1.x + t * p1.w + lane1, p1.y,
        p2.x + t * p2.w + lane2, p2.y, p2.x + t * p2.w - lane2, p2.y, track.lane);
    }
  }

  // Distance fog in the circuit's own colour.
  if (segment.fog > 0.02) {
    ctx.fillStyle = `${track.fog}${segment.fog.toFixed(3)})`;
    ctx.fillRect(0, p2.y, width, p1.y - p2.y);
  }
  void clipY;
}

function drawRocket(ctx, x, y, w, time) {
  ctx.save();
  ctx.translate(x, y + Math.sin(time * 16) * w * 0.05);
  const flame = ctx.createLinearGradient(0, w * 0.3, 0, w * 1.1);
  flame.addColorStop(0, '#fff3b0');
  flame.addColorStop(0.4, '#ff9a3c');
  flame.addColorStop(1, 'rgba(246,84,46,0)');
  ctx.fillStyle = flame;
  ctx.beginPath();
  ctx.moveTo(-w * 0.14, w * 0.3);
  ctx.lineTo(w * 0.14, w * 0.3);
  ctx.lineTo(0, w * (0.95 + 0.2 * Math.sin(time * 34)));
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#e8ecf6';
  ctx.beginPath();
  ctx.ellipse(0, 0, w * 0.2, w * 0.42, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f6542e';
  ctx.beginPath();
  ctx.ellipse(0, -w * 0.3, w * 0.13, w * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#c93c1c';
    ctx.beginPath();
    ctx.moveTo(side * w * 0.14, w * 0.08);
    ctx.lineTo(side * w * 0.42, w * 0.42);
    ctx.lineTo(side * w * 0.14, w * 0.4);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#22304a';
  ctx.beginPath();
  ctx.arc(0, -w * 0.08, w * 0.085, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// Screen-space particles: drift smoke, boost sparks, confetti, spray.
// Each particle carries its own gravity and drag so one pool serves all.
export function drawParticles(ctx, particles) {
  for (const p of particles) {
    const alpha = clamp(p.life / p.maxLife, 0, 1);
    ctx.globalAlpha = alpha * (p.alpha ?? 1);
    ctx.fillStyle = p.colour;
    if (p.shape === 'rect') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation || 0);
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (p.grow ? (1.6 - alpha * 0.6) : 1), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

export function drawSpeedLines(ctx, width, height, intensity, time) {
  if (intensity <= 0.02) return;
  ctx.save();
  ctx.strokeStyle = `rgba(255,255,255,${0.35 * intensity})`;
  ctx.lineWidth = 2.4;
  const cx = width / 2;
  const cy = height * 0.52;
  for (let i = 0; i < 26; i += 1) {
    const angle = (i / 26) * Math.PI * 2 + Math.sin(time * 3 + i) * 0.05;
    const inner = Math.min(width, height) * (0.34 + ((i * 37) % 10) * 0.016);
    const outer = inner + 60 + intensity * 150 + ((i * 53) % 40);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner * 0.72);
    ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer * 0.72);
    ctx.stroke();
  }
  ctx.restore();
}
