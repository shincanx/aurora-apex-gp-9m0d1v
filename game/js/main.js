// AURORA APEX GP — game state, race simulation, menus and HUD.
//
// The renderer (engine.js) only draws; this file decides. It owns the
// screen state machine (title, select, countdown, race, pause, results,
// Grand Prix podium), the physics of twelve karts, the item economy,
// and every piece of interface text. The simulation is deliberately
// readable: a kart is a distance along the circuit, a lateral offset,
// and a speed, plus timers for boosts, shields, spins and stars. That
// triple is enough for grid starts, rubber-banding, drift boosts,
// seeker rockets and photo finishes, and it keeps the whole race
// deterministic when seeded — which is how the demo scenes stage the
// exact moments the screenshots show, using the same code a player
// races against rather than a posed mock-up.

import {
  TRACKS, RACERS, ITEMS, GP_POINTS, SEGMENT_LENGTH, MAX_SPEED, LAPS,
  makeRng, clamp, lerp, formatTime, ordinal,
} from './tracks.js';
import { buildTrack, findSegment, drawScene, drawKart, drawItemBox, drawParticles, drawSpeedLines, roundRect, drawStar } from './engine.js';
import { SoundBox } from './audio.js';

const WIDTH = 1280;
const HEIGHT = 720;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = WIDTH;
canvas.height = HEIGHT;

const params = new URLSearchParams(window.location.search);
const demoScene = params.get('scene');
const timeScale = clamp(parseFloat(params.get('speed') || '1') || 1, 1, 12);
const sound = new SoundBox();

const game = {
  screen: 'menu', // menu | select | countdown | race | pause | results | podium
  mode: 'gp', // gp | single | trial
  trackIndex: clamp(parseInt(params.get('track') || '0', 10) || 0, 0, 2),
  menuTrack: 0,
  menuMode: 0,
  time: 0,
  skyOffset: 0,
  shake: 0,
  flash: 0,
  buttons: [],
  particles: [],
  rockets: [],
  announcements: [],
  gpPoints: RACERS.map(() => 0),
  gpRace: 0,
  results: null,
  demo: Boolean(demoScene),
  autopilot: Boolean(demoScene) || params.get('autopilot') === '1',
  rng: makeRng(demoScene ? 20261223 : (Date.now() % 2147483647)),
  race: null,
  track: TRACKS[0],
  built: null,
  position: 0,
  playerX: 0,
  countdown: 3.999,
  lastCountdownBeep: 4,
  menuDemoDist: 0,
};

const MODES = [
  { id: 'gp', name: 'GRAND PRIX', blurb: '3 races · championship points · final podium' },
  { id: 'single', name: 'SINGLE RACE', blurb: 'One circuit, twelve karts, three laps' },
  { id: 'trial', name: 'TIME TRIAL', blurb: 'Solo against your own best lap' },
];

const keys = {};
let pointer = { x: 0, y: 0 };

function announce(text, colour = '#ffffff', seconds = 2.2) {
  game.announcements.push({ text, colour, until: game.time + seconds, born: game.time });
  if (game.announcements.length > 3) game.announcements.shift();
}

function spawnParticles(x, y, count, options = {}) {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = (options.speed || 160) * (0.3 + Math.random() * 0.9);
    game.particles.push({
      x, y,
      vx: Math.cos(angle) * speed + (options.vx || 0),
      vy: Math.sin(angle) * speed * 0.6 + (options.vy || 0),
      life: 0, maxLife: (options.life || 0.7) * (0.6 + Math.random() * 0.8),
      size: (options.size || 6) * (0.5 + Math.random()),
      colour: (options.colours || ['#ffffff'])[Math.floor(Math.random() * (options.colours || ['#ffffff']).length)],
      gravity: options.gravity ?? 320,
      drag: options.drag ?? 0.6,
      shape: options.shape || 'circle',
      grow: options.grow || false,
      alpha: options.alpha ?? 1,
      rotation: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 9,
    });
  }
}

function updateParticles(dt) {
  for (const p of game.particles) {
    p.life += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += p.gravity * dt;
    p.vx *= Math.pow(p.drag, dt * 4);
    p.rotation += p.spin * dt;
  }
  game.particles = game.particles.filter((p) => p.life < p.maxLife);
}

// ------------------------------------------------------------ race setup

function makeKart(index, dist, offset) {
  return {
    index,
    racer: RACERS[index],
    dist,
    startDist: dist,
    offset,
    speed: 0,
    steerVisual: 0,
    driftVisual: 0,
    driftCharge: 0,
    drifting: false,
    boostTimer: 0,
    boostTier: 0,
    shieldTimer: 0,
    starTimer: 0,
    spinTimer: 0,
    magnetTimer: 0,
    slowTimer: 0,
    braking: false,
    finished: false,
    finishTime: null,
    laneBias: (game.rng() * 1.1 - 0.55),
    itemTimer: 4 + game.rng() * 9,
    bumpCooldown: 0,
    place: index + 1,
    lap: 1,
  };
}

function setupRace(trackIndex, mode) {
  game.trackIndex = trackIndex;
  game.track = TRACKS[trackIndex];
  game.mode = mode;
  game.built = buildTrack(game.track, makeRng(991 + trackIndex * 733));
  game.rockets = [];
  game.particles = [];
  game.announcements = [];
  game.shake = 0;
  game.flash = 0;

  const solo = mode === 'trial';
  const karts = [];
  // Grid: two columns, player eighth so the opening lap is a charge
  // through traffic rather than a parade. Rows stagger backward from
  // just past the start line.
  const gridOrder = solo ? [0] : [1, 2, 3, 4, 5, 6, 7, 0, 8, 9, 10, 11];
  gridOrder.forEach((racerIndex, slot) => {
    const row = Math.floor(slot / 2);
    const col = slot % 2 === 0 ? -0.42 : 0.42;
    const dist = 2300 - row * 640 + (slot % 2) * 90;
    karts.push(makeKart(racerIndex, dist, col));
  });
  const player = karts.find((k) => k.index === 0);
  game.race = {
    karts,
    player,
    time: 0,
    lapStart: 0,
    bestLap: null,
    lastLap: null,
    playerItem: null,
    roulette: 0,
    rouletteShown: null,
    message: '',
    finishedCount: 0,
  };
  game.position = ((player.dist % game.built.trackLength) + game.built.trackLength) % game.built.trackLength;
  game.playerX = player.offset;
  game.countdown = 3.999;
  game.lastCountdownBeep = 4;
  updatePlaces();
  return game.race;
}

function startRace(trackIndex, mode) {
  setupRace(trackIndex, mode);
  game.screen = 'countdown';
  sound.unlock();
  sound.startMusic();
}

function kartLap(kart) {
  const travelled = kart.dist - kart.startDist;
  return clamp(Math.floor(travelled / game.built.trackLength) + 1, 1, LAPS);
}

function raceProgress(kart) {
  return kart.dist;
}

function updatePlaces() {
  const sorted = [...game.race.karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return raceProgress(b) - raceProgress(a);
  });
  sorted.forEach((kart, i) => { kart.place = i + 1; });
  return sorted;
}

// --------------------------------------------------------------- items

function weightedItem(place, total) {
  // Leaders draw defence; the back of the field draws comebacks. The
  // weight curve is the whole catch-up economy in one line.
  const desperation = total <= 1 ? 0 : (place - 1) / (total - 1);
  const weights = ITEMS.map((item) => {
    const lean = (item.power - 3.5) / 2.5; // -1 defence .. +1 comeback
    return Math.max(0.12, 1 + lean * (desperation * 2.4 - 0.9));
  });
  let roll = game.rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < ITEMS.length; i += 1) {
    roll -= weights[i];
    if (roll <= 0) return ITEMS[i];
  }
  return ITEMS[ITEMS.length - 1];
}

function spinKart(kart, seconds, cause) {
  if (kart.starTimer > 0) return false;
  if (kart.shieldTimer > 0) {
    kart.shieldTimer = 0;
    if (kart.index === 0) announce('Bubble popped — hit absorbed!', '#9fe8ff');
    return false;
  }
  kart.spinTimer = Math.max(kart.spinTimer, seconds);
  kart.speed *= 0.32;
  kart.boostTimer = 0;
  if (kart.index === 0) {
    game.shake = 13;
    sound.spinOut();
    announce(cause || 'Spun out!', '#ff8fa3');
  }
  return true;
}

function useItem(kart, item) {
  const race = game.race;
  const sorted = updatePlaces();
  const ahead = sorted.filter((k) => k !== kart && raceProgress(k) > raceProgress(kart) && !k.finished);
  const nearestAhead = ahead.length ? ahead[ahead.length - 1] : null;
  if (kart.index === 0) sound.itemFired(item.id);

  if (item.id === 'bubble') {
    kart.shieldTimer = 13;
    if (kart.index === 0) announce('Bubble Shield up!', '#9fe8ff');
  } else if (item.id === 'oil') {
    const seg = findSegment(game.built.segments, kart.dist - SEGMENT_LENGTH * 2);
    seg.oil = { x: kart.offset, owner: kart.index, born: game.time };
    if (kart.index === 0) announce('Oil Slick dropped!', '#cfd6e4');
  } else if (item.id === 'magnet') {
    if (nearestAhead) {
      nearestAhead.magnetTimer = 2.4;
      kart.boostTimer = Math.max(kart.boostTimer, 0.7);
      kart.boostTier = 1;
      if (kart.index === 0) announce(`Magnet on ${nearestAhead.racer.name}!`, '#ff9a9a');
      if (nearestAhead.index === 0) announce('A magnet is dragging you back!', '#ff9a9a');
    } else if (kart.index === 0) announce('Magnet found nobody ahead', '#cfd6e4');
  } else if (item.id === 'rocket') {
    game.rockets.push({
      z: kart.dist + 500,
      offset: kart.offset,
      owner: kart.index,
      target: nearestAhead ? nearestAhead.index : null,
      speed: MAX_SPEED * 1.55,
      life: 6,
    });
    if (kart.index === 0) announce(nearestAhead ? `Seeker Rocket away — hunting ${nearestAhead.racer.name}!` : 'Seeker Rocket away!', '#ffb37a');
  } else if (item.id === 'thunder') {
    game.flash = 0.85;
    let hit = 0;
    for (const other of ahead) {
      other.slowTimer = Math.max(other.slowTimer, 2.6);
      other.speed *= 0.45;
      hit += 1;
    }
    if (kart.index === 0) announce(`Thunder Drum! ${hit} kart${hit === 1 ? '' : 's'} slowed`, '#ffe95e');
    else if (race.player.place < kart.place) announce(`${kart.racer.name} banged the Thunder Drum!`, '#ffe95e');
  } else if (item.id === 'comet') {
    kart.starTimer = 7;
    kart.boostTimer = Math.max(kart.boostTimer, 7);
    kart.boostTier = 2;
    if (kart.index === 0) announce('COMET STAR! Invincible!', '#ffe95e');
  }
}

function checkPickups(kart) {
  const seg = findSegment(game.built.segments, kart.dist);
  if (seg.itemRow && kart.speed > 800) {
    const offsets = [-0.55, 0, 0.55];
    for (let i = 0; i < 3; i += 1) {
      if (seg.itemRow.taken[i]) continue;
      if (Math.abs(kart.offset - offsets[i]) < 0.34) {
        seg.itemRow.taken[i] = true;
        seg.itemRow.respawn = game.time + 9;
        if (kart.index === 0) {
          if (!game.race.playerItem && game.race.roulette <= 0) {
            game.race.roulette = 1.15;
            announce('Item roulette spinning…', '#9fe8ff', 1.1);
          }
        } else if (!kart.noItems) {
          kart.itemTimer = Math.min(kart.itemTimer, 2.5 + game.rng() * 4);
        }
      }
    }
  }
  if (seg.boostPad && Math.abs(kart.offset - seg.boostPad.x) < 0.36 && kart.speed > 1200) {
    if (kart.boostTimer < 0.55) {
      kart.boostTimer = 0.85;
      kart.boostTier = Math.max(kart.boostTier, 1);
      if (kart.index === 0) {
        sound.boostWhoosh(1);
        announce('Boost pad!', '#7ae8ff', 0.9);
      }
    }
  }
  if (seg.obstacle && Math.abs(kart.offset - seg.obstacle.x) < 0.3 && kart.speed > 2600) {
    if (kart.starTimer > 0 || kart.shieldTimer > 0) {
      seg.obstacle = null;
      if (kart.index === 0) announce('Smashed through!', '#ffe95e', 1);
    } else if (kart.bumpCooldown <= 0) {
      kart.speed *= 0.42;
      kart.bumpCooldown = 1.2;
      if (kart.index === 0) {
        game.shake = 15;
        sound.bump();
        announce('Obstacle! Speed lost', '#ff8fa3', 1.2);
      }
    }
  }
  if (seg.oil && seg.oil.owner !== kart.index && Math.abs(kart.offset - seg.oil.x) < 0.32 && kart.speed > 2000) {
    if (spinKart(kart, 1.5, 'Oil slick! You spun out')) seg.oil = null;
    else if (kart.shieldTimer === 0 && kart.starTimer > 0) seg.oil = null;
  }
}

// ------------------------------------------------------------- physics

function updateKartCommon(kart, dt) {
  kart.boostTimer = Math.max(0, kart.boostTimer - dt);
  kart.shieldTimer = Math.max(0, kart.shieldTimer - dt);
  kart.starTimer = Math.max(0, kart.starTimer - dt);
  kart.spinTimer = Math.max(0, kart.spinTimer - dt);
  kart.magnetTimer = Math.max(0, kart.magnetTimer - dt);
  kart.slowTimer = Math.max(0, kart.slowTimer - dt);
  kart.bumpCooldown = Math.max(0, kart.bumpCooldown - dt);
  if (kart.magnetTimer > 0) {
    kart.speed = Math.max(1600, kart.speed - MAX_SPEED * 0.55 * dt);
  }
  kart.dist += kart.speed * dt;
  const finishDist = kart.startDist + LAPS * game.built.trackLength;
  if (!kart.finished && kart.dist >= finishDist) {
    kart.finished = true;
    kart.finishTime = game.race.time;
    game.race.finishedCount += 1;
  }
}

function updatePlayer(dt) {
  const race = game.race;
  const player = race.player;
  const seg = findSegment(game.built.segments, player.dist + 900);
  const speedPercent = player.speed / MAX_SPEED;
  const steerInput = (keys.ArrowRight || keys.KeyD ? 1 : 0) - (keys.ArrowLeft || keys.KeyA ? 1 : 0);
  const throttle = keys.ArrowUp || keys.KeyW;
  const brake = keys.ArrowDown || keys.KeyS;
  const driftKey = keys.ShiftLeft || keys.ShiftRight || keys.Space;

  let steer = steerInput;
  let wantThrottle = throttle;
  let wantDrift = driftKey;
  if (game.autopilot) {
    // The autopilot is a competent club racer: aim at the racing line,
    // lift for the sharpest bends, drift the long ones, spend items.
    const line = clamp(seg.curve * 0.15, -0.66, 0.66);
    const error = line - player.offset;
    steer = clamp(error * 2.4, -1, 1);
    wantThrottle = true;
    wantDrift = Math.abs(seg.curve) > 2.7 && speedPercent > 0.55;
    if (race.playerItem && game.rng() < dt * 0.25) firePlayerItem();
  }

  player.steerVisual = lerp(player.steerVisual, steer, Math.min(1, dt * 9));
  player.braking = Boolean(brake && !game.autopilot);

  if (player.spinTimer > 0) {
    player.speed = Math.max(900, player.speed - MAX_SPEED * 0.8 * dt);
    player.driftVisual = Math.sin(game.time * 14) * 1.4;
    player.drifting = false;
    player.driftCharge = 0;
  } else {
    const boosting = player.boostTimer > 0;
    const topSpeed = MAX_SPEED * (boosting ? (player.boostTier > 1 ? 1.34 : 1.2) : 1)
      * (player.slowTimer > 0 ? 0.55 : 1);
    if (wantThrottle || boosting) {
      player.speed += (boosting ? MAX_SPEED * 0.85 : MAX_SPEED * 0.42) * dt * (1 - player.speed / (topSpeed * 1.25));
    } else if (brake) {
      player.speed -= MAX_SPEED * 0.95 * dt;
    } else {
      player.speed -= MAX_SPEED * 0.16 * dt;
    }
    // Off-road drag: snow, ash and sand all bite the same way.
    if (Math.abs(player.offset) > 1.02 && !boosting) {
      player.speed -= MAX_SPEED * 0.62 * dt;
      if (speedPercent > 0.3 && Math.random() < dt * 22) {
        spawnParticles(WIDTH / 2 + (Math.random() - 0.5) * 190, HEIGHT - 92, 2, {
          colours: ['#ffffff', '#dfeaf2', '#b9c9d8'], speed: 130, vy: -70, size: 9, life: 0.55, grow: true, alpha: 0.75,
        });
      }
    }
    player.speed = clamp(player.speed, 0, topSpeed);

    // Steering authority grows with speed, then eases at the top end.
    const authority = (1.55 + speedPercent * 1.15) * dt;
    const wasDrifting = player.drifting;
    player.drifting = Boolean(wantDrift && Math.abs(steer) > 0.25 && speedPercent > 0.42);
    if (player.drifting) {
      player.offset += steer * authority * 1.5;
      player.driftVisual = lerp(player.driftVisual, steer, Math.min(1, dt * 7));
      player.driftCharge = clamp(player.driftCharge + dt * (0.34 + Math.abs(seg.curve) * 0.075), 0, 1);
      player.speed -= MAX_SPEED * 0.028 * dt;
      if (Math.random() < dt * 46) {
        spawnParticles(WIDTH / 2 - steer * 95 + (Math.random() - 0.5) * 60, HEIGHT - 86, 2, {
          colours: ['#ffffff', '#cfe6f5', '#9fc4dd'], speed: 90, vx: -steer * 150, vy: -46,
          size: 11, life: 0.6, grow: true, alpha: 0.8,
        });
      }
    } else {
      player.offset += steer * authority;
      player.driftVisual = lerp(player.driftVisual, 0, Math.min(1, dt * 8));
      if (wasDrifting && player.driftCharge > 0.28) {
        const tier = player.driftCharge > 0.72 ? 2 : 1;
        player.boostTimer = Math.max(player.boostTimer, 0.65 + player.driftCharge * 1.15);
        player.boostTier = tier;
        sound.boostWhoosh(tier);
        announce(tier > 1 ? 'ORANGE DRIFT BOOST!' : 'Drift boost!', tier > 1 ? '#ffb37a' : '#7ae8ff', 1.1);
        spawnParticles(WIDTH / 2, HEIGHT - 80, 26, {
          colours: tier > 1 ? ['#ffd23c', '#ff9a3c', '#fff3b0'] : ['#7ae8ff', '#3ec6ff', '#ffffff'],
          speed: 240, vy: 60, size: 6, life: 0.5,
        });
      }
      player.driftCharge = 0;
    }
    // Centrifugal push: the bend throws the kart outward, drifting
    // converts some of that throw into rotation instead.
    const push = seg.curve * speedPercent * dt * (player.drifting ? 0.16 : 0.31);
    player.offset -= push;
    player.offset = clamp(player.offset, -2.35, 2.35);
  }

  const lapBefore = kartLap(player);
  updateKartCommon(player, dt);
  const lapAfter = kartLap(player);
  player.lap = lapAfter;
  if (!player.finished && lapAfter > lapBefore) {
    const lapTime = race.time - race.lapStart;
    race.lastLap = lapTime;
    if (!race.bestLap || lapTime < race.bestLap) race.bestLap = lapTime;
    race.lapStart = race.time;
    sound.lapChime(lapAfter === LAPS);
    announce(lapAfter === LAPS ? 'FINAL LAP!' : `Lap ${lapAfter} — ${formatTime(lapTime)}`,
      lapAfter === LAPS ? '#ffe95e' : '#ffffff', 2.4);
  }
  checkPickups(player);
  game.position = ((player.dist % game.built.trackLength) + game.built.trackLength) % game.built.trackLength;
  game.playerX = player.offset;
  game.skyOffset += seg.curve * speedPercent * dt * 0.55;
  sound.setEngine(speedPercent, player.boostTimer > 0);
  sound.setDrift(player.drifting);
}

function updateAI(kart, dt) {
  const seg = findSegment(game.built.segments, kart.dist + 1100);
  const player = game.race.player;
  if (kart.spinTimer > 0) {
    kart.speed = Math.max(700, kart.speed - MAX_SPEED * 0.85 * dt);
    kart.driftVisual = Math.sin(game.time * 13 + kart.index) * 1.3;
  } else {
    // Gentle rubber-banding keeps the pack honest: far ahead eases
    // off a touch, far behind finds a little extra, nobody teleports.
    const gap = kart.dist - player.dist;
    const band = clamp(1 - gap / 90000, 0.93, 1.07);
    let target = MAX_SPEED * kart.racer.skill * 1.028 * band;
    if (Math.abs(seg.curve) > 3.1) target *= 0.86;
    else if (Math.abs(seg.curve) > 2.2) target *= 0.93;
    if (kart.boostTimer > 0) target = MAX_SPEED * (kart.boostTier > 1 ? 1.3 : 1.18);
    if (kart.slowTimer > 0) target *= 0.55;
    if (Math.abs(kart.offset) > 1.02) target *= 0.62;
    const accel = kart.speed < target ? MAX_SPEED * 0.34 : MAX_SPEED * 0.8;
    kart.speed += clamp(target - kart.speed, -accel * dt, accel * dt);
    kart.braking = target < kart.speed - 900;

    // Racing line with a personal lane, plus simple avoidance.
    let line = clamp(seg.curve * 0.15, -0.68, 0.68) + kart.laneBias * 0.55;
    if (seg.obstacle && Math.abs(kart.offset - seg.obstacle.x) < 0.5) {
      line = seg.obstacle.x + (kart.offset >= seg.obstacle.x ? 0.75 : -0.75);
    }
    for (const other of game.race.karts) {
      if (other === kart) continue;
      const aheadBy = other.dist - kart.dist;
      if (aheadBy > 0 && aheadBy < 1500 && Math.abs(other.offset - kart.offset) < 0.42) {
        line += kart.offset >= other.offset ? 0.55 : -0.55;
      }
    }
    line = clamp(line, -0.92, 0.92);
    const steer = clamp((line - kart.offset) * 2.2, -1, 1);
    kart.steerVisual = lerp(kart.steerVisual, steer, Math.min(1, dt * 6));
    kart.offset += steer * dt * (1.15 + (kart.speed / MAX_SPEED) * 0.7);
    kart.offset -= seg.curve * (kart.speed / MAX_SPEED) * dt * 0.2;
    kart.offset = clamp(kart.offset, -1.5, 1.5);
    const drifting = Math.abs(seg.curve) > 2.6 && kart.speed > MAX_SPEED * 0.55;
    kart.driftVisual = lerp(kart.driftVisual, drifting ? Math.sign(seg.curve) * 0.85 : 0, Math.min(1, dt * 5));
    kart.driftCharge = drifting ? clamp(kart.driftCharge + dt * 0.5, 0, 1) : 0;
    if (!drifting && kart.driftCharge > 0.55 && game.rng() < dt * 2) {
      kart.boostTimer = Math.max(kart.boostTimer, 0.9);
      kart.boostTier = 1;
      kart.driftCharge = 0;
    }

    // AI spends items on a temperament-scaled timer.
    kart.itemTimer -= dt * (0.6 + kart.racer.temper);
    if (kart.itemTimer <= 0 && !kart.finished) {
      kart.itemTimer = 12 + game.rng() * 13;
      const item = weightedItem(kart.place, game.race.karts.length);
      useItem(kart, item);
    }
  }
  updateKartCommon(kart, dt);
  kart.lap = kartLap(kart);
  checkPickups(kart);
}

function updateCollisions(dt) {
  const karts = game.race.karts;
  for (let i = 0; i < karts.length; i += 1) {
    for (let j = i + 1; j < karts.length; j += 1) {
      const a = karts[i];
      const b = karts[j];
      const dz = Math.abs(a.dist - b.dist);
      if (dz > 300 || Math.abs(a.offset - b.offset) > 0.34) continue;
      if (a.bumpCooldown > 0 || b.bumpCooldown > 0) continue;
      a.bumpCooldown = 0.7;
      b.bumpCooldown = 0.7;
      const push = a.offset >= b.offset ? 1 : -1;
      a.offset = clamp(a.offset + push * 0.14, -2.2, 2.2);
      b.offset = clamp(b.offset - push * 0.14, -2.2, 2.2);
      // A comet star bulldozes; everyone else trades paint and speed.
      if (a.starTimer > 0 && b.starTimer <= 0) spinKart(b, 1.6, `${a.racer.name} flattened you!`);
      else if (b.starTimer > 0 && a.starTimer <= 0) spinKart(a, 1.6, `${b.racer.name} flattened you!`);
      else {
        const slower = Math.min(a.speed, b.speed);
        a.speed = slower + (a.speed - slower) * 0.35;
        b.speed = slower + (b.speed - slower) * 0.35;
      }
      if (a.index === 0 || b.index === 0) {
        game.shake = Math.max(game.shake, 8);
        sound.bump();
        const rival = a.index === 0 ? b : a;
        announce(`Bumped ${rival.racer.name}!`, '#ffd9a0', 1);
      }
    }
  }
  void dt;
}

function updateRockets(dt) {
  for (const rocket of game.rockets) {
    rocket.life -= dt;
    rocket.z += rocket.speed * dt;
    const target = game.race.karts.find((k) => k.index === rocket.target);
    if (target) {
      rocket.offset = lerp(rocket.offset, target.offset, Math.min(1, dt * 3.2));
      if (rocket.z >= target.dist - 160 && rocket.z <= target.dist + 700) {
        spinKart(target, 1.9, 'Seeker Rocket hit you!');
        if (rocket.owner === 0) announce(`Rocket hit ${target.racer.name}!`, '#ffb37a');
        rocket.life = 0;
        spawnParticles(WIDTH / 2, HEIGHT * 0.44, 30, {
          colours: ['#ffd23c', '#ff9a3c', '#f6542e', '#ffffff'], speed: 300, size: 7, life: 0.7,
        });
      }
    }
  }
  game.rockets = game.rockets.filter((r) => r.life > 0);
}

function firePlayerItem() {
  const race = game.race;
  if (!race || !race.playerItem || race.roulette > 0) return;
  const item = race.playerItem;
  race.playerItem = null;
  useItem(race.player, item);
}

function updateRace(dt) {
  const race = game.race;
  race.time += dt;
  updatePlayer(dt);
  for (const kart of race.karts) {
    if (kart.index !== 0) updateAI(kart, dt);
  }
  updateCollisions(dt);
  updateRockets(dt);
  updatePlaces();

  if (race.roulette > 0) {
    race.roulette -= dt;
    race.rouletteShown = ITEMS[Math.floor(game.time * 11) % ITEMS.length];
    if (Math.random() < dt * 9) sound.rouletteTick();
    if (race.roulette <= 0) {
      race.playerItem = weightedItem(race.player.place, race.karts.length);
      race.rouletteShown = race.playerItem;
      sound.itemReady();
      announce(`${race.playerItem.name}! Press E`, race.playerItem.colour, 1.8);
    }
  }

  // Item rows respawn so the back of the field is never starved.
  for (const seg of game.built.segments) {
    if (seg.itemRow && seg.itemRow.respawn && game.time > seg.itemRow.respawn) {
      seg.itemRow.taken = [false, false, false];
      seg.itemRow.respawn = 0;
    }
  }

  if (race.player.finished && game.screen === 'race') finishRace();
}

function finishRace() {
  const sorted = updatePlaces();
  const player = game.race.player;
  game.results = {
    order: sorted.map((kart) => ({
      index: kart.index,
      name: kart.racer.name,
      place: kart.place,
      time: kart.finishTime ?? (game.race.time + Math.max(0, (kart.startDist + LAPS * game.built.trackLength - kart.dist)) / (MAX_SPEED * 0.82)),
      points: game.mode === 'gp' ? GP_POINTS[kart.place - 1] : 0,
    })),
    playerPlace: player.place,
    bestLap: game.race.bestLap,
    raceTime: game.race.time,
  };
  if (game.mode === 'gp') {
    for (const row of game.results.order) game.gpPoints[row.index] += row.points;
  }
  game.screen = 'results';
  sound.fanfare();
  sound.silenceEngine();
  sound.setDrift(false);
  spawnParticles(WIDTH / 2, HEIGHT * 0.3, 130, {
    colours: ['#37e0b0', '#ffd23c', '#ff5d73', '#6fd8ff', '#b06ee8', '#ffffff'],
    speed: 420, vy: -160, size: 9, life: 1.7, shape: 'rect', gravity: 520,
  });
}

function gpStandings() {
  return RACERS.map((racer, index) => ({ index, name: racer.name, points: game.gpPoints[index] }))
    .sort((a, b) => b.points - a.points);
}

// ------------------------------------------------------------------ HUD

function panel(x, y, w, h, alpha = 0.55) {
  ctx.fillStyle = `rgba(7,12,26,${alpha})`;
  roundRect(ctx, x, y, w, h, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1.5;
  roundRect(ctx, x, y, w, h, 14);
  ctx.stroke();
}

function text(str, x, y, size, colour = '#ffffff', align = 'left', weight = 800) {
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 5;
  ctx.fillStyle = colour;
  ctx.fillText(str, x, y);
  ctx.shadowBlur = 0;
}

function drawMinimap(x, y, w, h) {
  // Integrate the authored curves into a closed-ish outline once per
  // track, then plot every kart as a coloured dot. The player dot is
  // ringed white so it can be found at a glance.
  if (!game.minimapPoints || game.minimapTrack !== game.trackIndex) {
    const points = [];
    let heading = 0;
    let px = 0;
    let py = 0;
    const segs = game.built.segments;
    for (let i = 0; i < segs.length; i += 4) {
      heading += segs[i].curve * 0.0035;
      px += Math.sin(heading) * 4;
      py -= Math.cos(heading) * 4;
      points.push([px, py]);
    }
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const minX = Math.min(...xs); const maxX = Math.max(...xs);
    const minY = Math.min(...ys); const maxY = Math.max(...ys);
    game.minimapPoints = points.map(([a, b]) => [
      (a - minX) / Math.max(1, maxX - minX),
      (b - minY) / Math.max(1, maxY - minY),
    ]);
    game.minimapTrack = game.trackIndex;
  }
  panel(x, y, w, h, 0.5);
  const points = game.minimapPoints;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  points.forEach(([a, b], i) => {
    const sx = x + 14 + a * (w - 28);
    const sy = y + 14 + b * (h - 28);
    if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
  });
  ctx.closePath();
  ctx.stroke();
  ctx.strokeStyle = game.track.accent;
  ctx.lineWidth = 2.4;
  ctx.stroke();
  for (const kart of game.race.karts) {
    const frac = (((kart.dist % game.built.trackLength) + game.built.trackLength) % game.built.trackLength)
      / game.built.trackLength;
    const idx = Math.floor(frac * points.length) % points.length;
    const [a, b] = points[idx];
    const sx = x + 14 + a * (w - 28);
    const sy = y + 14 + b * (h - 28);
    ctx.fillStyle = kart.racer.body;
    ctx.beginPath();
    ctx.arc(sx, sy, kart.index === 0 ? 6 : 4.4, 0, Math.PI * 2);
    ctx.fill();
    if (kart.index === 0) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
  }
  text(game.track.name.toUpperCase(), x + w / 2, y + h - 12, 12, 'rgba(255,255,255,0.85)', 'center', 800);
}

function drawItemSlot(x, y, size) {
  const race = game.race;
  panel(x, y, size, size, 0.62);
  const shown = race.roulette > 0 ? race.rouletteShown : race.playerItem;
  if (shown) {
    const grad = ctx.createLinearGradient(x, y, x, y + size);
    grad.addColorStop(0, shown.colour);
    grad.addColorStop(1, 'rgba(20,26,44,0.9)');
    ctx.fillStyle = grad;
    roundRect(ctx, x + 7, y + 7, size - 14, size - 14, 12);
    ctx.fill();
    text(shown.icon, x + size / 2, y + size / 2 - 8, 44, '#ffffff', 'center', 900);
    text(shown.name.toUpperCase(), x + size / 2, y + size - 16, 11.5, '#ffffff', 'center', 900);
    if (race.roulette <= 0) {
      const pulse = 0.6 + 0.4 * Math.sin(game.time * 6);
      ctx.strokeStyle = `rgba(255,233,94,${pulse})`;
      ctx.lineWidth = 3.4;
      roundRect(ctx, x + 3, y + 3, size - 6, size - 6, 14);
      ctx.stroke();
      text('E', x + size - 13, y + 15, 15, '#ffe95e', 'center', 900);
    }
  } else {
    text('?', x + size / 2, y + size / 2 - 6, 40, 'rgba(255,255,255,0.4)', 'center', 900);
    text('ITEM', x + size / 2, y + size - 16, 11.5, 'rgba(255,255,255,0.55)', 'center', 900);
  }
}

function drawHUD() {
  const race = game.race;
  const player = race.player;
  // Position + lap, top left, huge enough to read in a thumbnail.
  panel(18, 16, 252, 104);
  text(ordinal(player.place), 38, 58, 56, player.place === 1 ? '#ffe95e' : '#ffffff', 'left', 900);
  text(`/ ${race.karts.length}`, 150, 72, 24, 'rgba(255,255,255,0.75)', 'left', 800);
  text(`LAP ${player.lap}/${LAPS}`, 38, 102, 23, game.track.accent, 'left', 900);
  // Lap pips.
  for (let i = 0; i < LAPS; i += 1) {
    ctx.fillStyle = i < player.lap ? game.track.accent : 'rgba(255,255,255,0.25)';
    ctx.beginPath();
    ctx.arc(176 + i * 26, 102, 8, 0, Math.PI * 2);
    ctx.fill();
  }
  // Timer block, top centre.
  panel(WIDTH / 2 - 150, 16, 300, 66);
  text(formatTime(race.time), WIDTH / 2, 40, 34, '#ffffff', 'center', 900);
  text(race.bestLap ? `BEST LAP ${formatTime(race.bestLap)}` : `${game.track.name.toUpperCase()} · ${MODES.find((m) => m.id === game.mode).name}`,
    WIDTH / 2, 68, 14, 'rgba(255,255,255,0.8)', 'center', 800);
  // Item slot under the timer (hidden while the grid counts down).
  if (game.screen !== 'countdown') drawItemSlot(WIDTH / 2 - 52, 94, 104);
  // Position tower, right edge.
  if (race.karts.length > 1) {
    const sorted = [...race.karts].sort((a, b) => a.place - b.place);
    panel(WIDTH - 196, 16, 178, 34 + sorted.length * 25);
    text('POSITIONS', WIDTH - 107, 36, 14, 'rgba(255,255,255,0.75)', 'center', 900);
    sorted.forEach((kart, i) => {
      const y = 62 + i * 25;
      if (kart.index === 0) {
        ctx.fillStyle = 'rgba(55,224,176,0.28)';
        roundRect(ctx, WIDTH - 188, y - 11, 162, 22, 7);
        ctx.fill();
      }
      ctx.fillStyle = kart.racer.body;
      roundRect(ctx, WIDTH - 182, y - 7, 15, 14, 4);
      ctx.fill();
      text(`${kart.place}. ${kart.racer.name}`, WIDTH - 160, y, 16,
        kart.index === 0 ? '#ffffff' : 'rgba(255,255,255,0.88)', 'left', kart.index === 0 ? 900 : 700);
      if (kart.finished) text('🏁', WIDTH - 34, y, 14, '#ffffff', 'center');
    });
  }
  drawMinimap(18, HEIGHT - 196, 196, 178);
  // Speedometer, bottom right.
  const kmh = Math.round((player.speed / MAX_SPEED) * 122);
  panel(WIDTH - 232, HEIGHT - 118, 214, 100);
  text(String(kmh), WIDTH - 150, HEIGHT - 82, 54, player.boostTimer > 0 ? '#7ae8ff' : '#ffffff', 'center', 900);
  text('km/h', WIDTH - 62, HEIGHT - 64, 19, 'rgba(255,255,255,0.75)', 'left', 800);
  // Drift charge bar.
  const barX = WIDTH - 212;
  const barY = HEIGHT - 40;
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  roundRect(ctx, barX, barY, 174, 12, 6);
  ctx.fill();
  if (player.driftCharge > 0.02 || player.boostTimer > 0) {
    const fill = player.boostTimer > 0 ? 1 : player.driftCharge;
    const grad = ctx.createLinearGradient(barX, 0, barX + 174, 0);
    grad.addColorStop(0, '#3ec6ff');
    grad.addColorStop(0.72, '#3ec6ff');
    grad.addColorStop(1, '#ff9a3c');
    ctx.fillStyle = grad;
    roundRect(ctx, barX, barY, 174 * fill, 12, 6);
    ctx.fill();
  }
  text(player.boostTimer > 0 ? 'BOOST!' : 'DRIFT', barX + 87, barY - 14, 13,
    player.boostTimer > 0 ? '#7ae8ff' : 'rgba(255,255,255,0.7)', 'center', 900);
  // Active effect chips.
  const chips = [];
  if (player.shieldTimer > 0) chips.push(['BUBBLE', '#6fd8ff']);
  if (player.starTimer > 0) chips.push(['COMET STAR', '#ffe95e']);
  if (player.slowTimer > 0) chips.push(['THUNDERED', '#ffd23c']);
  chips.forEach(([label, colour], i) => {
    const x = WIDTH / 2 - 70;
    const y = 212 + i * 34;
    panel(x, y, 140, 28, 0.6);
    text(label, x + 70, y + 14, 14, colour, 'center', 900);
  });
  drawAnnouncements();
}

function drawAnnouncements() {
  game.announcements = game.announcements.filter((a) => game.time < a.until);
  game.announcements.forEach((a, i) => {
    const age = game.time - a.born;
    const scale = age < 0.16 ? 0.7 + (age / 0.16) * 0.3 : 1;
    ctx.save();
    ctx.translate(WIDTH / 2, 268 + i * 46);
    ctx.scale(scale, scale);
    text(a.text, 0, 0, 31, a.colour, 'center', 900);
    ctx.restore();
  });
}

function drawPlayerKart() {
  const player = game.race.player;
  const speedPercent = player.speed / MAX_SPEED;
  const bounce = Math.sin(game.time * (10 + speedPercent * 16)) * 2.2 * speedPercent;
  const x = WIDTH / 2 + player.steerVisual * 26;
  const y = HEIGHT - 26 + bounce;
  const flame = player.boostTimer > 0 ? player.boostTier + 1 : (player.driftCharge > 0.72 ? 2 : player.driftCharge > 0.28 ? 1 : 0);
  drawKart(ctx, x, y, 292, player.racer, {
    steer: player.steerVisual,
    drift: player.driftVisual,
    flame,
    shield: player.shieldTimer > 0,
    star: player.starTimer > 0,
    brake: player.braking,
    time: game.time,
  });
  if (player.boostTimer > 0) drawSpeedLines(ctx, WIDTH, HEIGHT, clamp(speedPercent - 0.55, 0, 0.6), game.time);
}

// --------------------------------------------------------------- screens

function button(x, y, w, h, label, action, options = {}) {
  const hovered = pointer.x >= x && pointer.x <= x + w && pointer.y >= y && pointer.y <= y + h;
  const active = options.active;
  ctx.fillStyle = active ? game.track.accent : hovered ? 'rgba(255,255,255,0.92)' : 'rgba(10,16,34,0.78)';
  roundRect(ctx, x, y, w, h, 14);
  ctx.fill();
  ctx.strokeStyle = active ? '#ffffff' : 'rgba(255,255,255,0.4)';
  ctx.lineWidth = active ? 3 : 1.6;
  roundRect(ctx, x, y, w, h, 14);
  ctx.stroke();
  text(label, x + w / 2, y + h / 2 - (options.sub ? 11 : 0), options.size || 24,
    active ? '#06251c' : hovered ? '#10182e' : '#ffffff', 'center', 900);
  if (options.sub) {
    text(options.sub, x + w / 2, y + h / 2 + 17, 14,
      active ? 'rgba(6,37,28,0.8)' : hovered ? 'rgba(16,24,46,0.75)' : 'rgba(255,255,255,0.72)', 'center', 700);
  }
  game.buttons.push({ x, y, w, h, action });
}

function drawTitle(x, y, scale = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  const grad = ctx.createLinearGradient(-320, 0, 320, 0);
  grad.addColorStop(0, '#37e0b0');
  grad.addColorStop(0.5, '#7ae8ff');
  grad.addColorStop(1, '#b06ee8');
  ctx.font = '900 86px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 14;
  ctx.fillStyle = grad;
  ctx.fillText('AURORA APEX', 0, 0);
  ctx.font = '900 44px system-ui, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('G R A N D   P R I X', 0, 62);
  ctx.shadowBlur = 0;
  ctx.restore();
}

function drawMenu() {
  // The title screen races itself: an autopilot lap behind the logo.
  drawScene(ctx, WIDTH, HEIGHT, game);
  ctx.fillStyle = 'rgba(4,8,20,0.34)';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  drawTitle(WIDTH / 2, 128);
  text('Twelve karts · three circuits · drift boosts · item roulette', WIDTH / 2, 232, 21, 'rgba(255,255,255,0.92)', 'center', 700);
  button(WIDTH / 2 - 190, 282, 380, 68, '▶  RACE', () => { game.screen = 'select'; sound.unlock(); sound.menuPick(); }, { size: 30 });
  button(WIDTH / 2 - 190, 366, 380, 58, 'HOW TO PLAY', () => { game.screen = 'help'; sound.unlock(); sound.menuPick(); });
  button(WIDTH / 2 - 190, 440, 380, 58, sound.muted ? 'SOUND: OFF' : 'SOUND: ON', () => {
    sound.unlock();
    sound.toggleMute();
  });
  panel(WIDTH / 2 - 430, 536, 860, 132, 0.58);
  text('Steer ←→ / AD · Accelerate ↑ / W · Brake ↓ / S', WIDTH / 2, 566, 20, '#ffffff', 'center', 800);
  text('Drift SHIFT / SPACE (hold through bends, release to boost) · Item E · Pause P', WIDTH / 2, 600, 20, '#ffffff', 'center', 800);
  text('Grab ? boxes for Magnet, Bubble, Rocket, Oil, Thunder Drum and Comet Star', WIDTH / 2, 634, 19, game.track.accent, 'center', 800);
}

function drawHelp() {
  drawScene(ctx, WIDTH, HEIGHT, game);
  ctx.fillStyle = 'rgba(4,8,20,0.62)';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  drawTitle(WIDTH / 2, 92, 0.72);
  panel(WIDTH / 2 - 470, 176, 940, 408, 0.72);
  const lines = [
    ['GOAL', 'Finish 3 laps ahead of 11 rivals. In a Grand Prix, points across'],
    ['', 'Aurora Fjord, Ember Caldera and Coral Atoll decide the champion.'],
    ['DRIFT', 'Hold SHIFT + steer through a bend. Blue flame = boost,'],
    ['', 'orange flame = bigger boost. Release to fire it.'],
    ['ITEMS', 'Drive through ? boxes. Racers further back draw stronger'],
    ['', 'items — a race is never over until the line. Press E to use.'],
    ['LINES', 'Boost pads hide on apexes. Snow, ash and sand slow you down.'],
    ['', 'Bumping rivals trades speed; a Comet Star bulldozes through.'],
  ];
  lines.forEach(([head, body], i) => {
    const y = 222 + i * 42;
    if (head) text(head, WIDTH / 2 - 420, y, 21, game.track.accent, 'left', 900);
    text(body, WIDTH / 2 - 280, y, 20, '#ffffff', 'left', 600);
  });
  button(WIDTH / 2 - 150, 614, 300, 58, 'BACK', () => { game.screen = 'menu'; });
}

function drawSelect() {
  drawScene(ctx, WIDTH, HEIGHT, game);
  ctx.fillStyle = 'rgba(4,8,20,0.5)';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  text('CHOOSE YOUR RACE', WIDTH / 2, 74, 46, '#ffffff', 'center', 900);
  MODES.forEach((mode, i) => {
    button(150 + i * 340, 122, 310, 76, mode.name, () => {
      game.menuMode = i;
      sound.unlock(); sound.menuMove();
    }, { active: game.menuMode === i, sub: mode.blurb, size: 23 });
  });
  TRACKS.forEach((track, i) => {
    const x = 150 + i * 340;
    const y = 232;
    const active = game.menuTrack === i;
    const grad = ctx.createLinearGradient(x, y, x, y + 250);
    grad.addColorStop(0, track.sky[1]);
    grad.addColorStop(0.62, track.horizon);
    grad.addColorStop(1, track.ground[0]);
    ctx.fillStyle = grad;
    roundRect(ctx, x, y, 310, 250, 18);
    ctx.fill();
    ctx.strokeStyle = active ? '#ffffff' : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = active ? 4.5 : 1.6;
    roundRect(ctx, x, y, 310, 250, 18);
    ctx.stroke();
    // Mini road wedge + kart on each card.
    ctx.fillStyle = track.road[0];
    ctx.beginPath();
    ctx.moveTo(x + 118, y + 250);
    ctx.lineTo(x + 146, y + 128);
    ctx.lineTo(x + 164, y + 128);
    ctx.lineTo(x + 192, y + 250);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = track.rumble[0];
    ctx.fillRect(x + 112, y + 238, 8, 12);
    ctx.fillRect(x + 190, y + 238, 8, 12);
    drawKart(ctx, x + 155, y + 238, 104, RACERS[i + 1], { time: game.time });
    if (track.aurora) {
      ctx.strokeStyle = 'rgba(64,255,178,0.8)';
      ctx.lineWidth = 7;
      ctx.beginPath();
      for (let px = 0; px <= 310; px += 16) {
        const py = y + 44 + Math.sin(px * 0.03 + game.time) * 13;
        if (px === 0) ctx.moveTo(x + px, py); else ctx.lineTo(x + px, py);
      }
      ctx.stroke();
    }
    text(track.name.toUpperCase(), x + 155, y + 282, 25, '#ffffff', 'center', 900);
    text(track.tagline, x + 155, y + 312, 15.5, 'rgba(255,255,255,0.82)', 'center', 600);
    game.buttons.push({
      x, y, w: 310, h: 330,
      action: () => { game.menuTrack = i; sound.unlock(); sound.menuMove(); },
    });
  });
  const mode = MODES[game.menuMode];
  const startLabel = mode.id === 'gp' ? 'START GRAND PRIX →' : mode.id === 'trial' ? 'START TIME TRIAL →' : 'START RACE →';
  button(WIDTH / 2 - 230, 596, 460, 72, startLabel, () => {
    if (mode.id === 'gp') {
      game.gpPoints = RACERS.map(() => 0);
      game.gpRace = 0;
      startRace(0, 'gp');
    } else {
      startRace(game.menuTrack, mode.id);
    }
  }, { size: 27 });
  button(36, 596, 170, 72, '← BACK', () => { game.screen = 'menu'; });
  if (mode.id === 'gp') {
    text('Grand Prix visits all three circuits in order', WIDTH / 2, 566, 17, 'rgba(255,255,255,0.85)', 'center', 700);
  }
}

function drawCountdown() {
  drawScene(ctx, WIDTH, HEIGHT, game);
  drawPlayerKart();
  drawHUD();
  const value = Math.ceil(game.countdown);
  panel(WIDTH / 2 - 330, 236, 660, 92, 0.55);
  text(`${game.track.name.toUpperCase()}`, WIDTH / 2, 268, 40, '#ffffff', 'center', 900);
  text(`${MODES.find((m) => m.id === game.mode).name} · ${LAPS} LAPS · ${game.race.karts.length} KARTS`,
    WIDTH / 2, 304, 18, game.track.accent, 'center', 800);
  const frac = game.countdown - Math.floor(game.countdown);
  const scale = 1 + (1 - frac) * 0.35;
  ctx.save();
  ctx.translate(WIDTH / 2, HEIGHT * 0.56);
  ctx.scale(scale, scale);
  text(value > 0 ? String(value) : 'GO!', 0, 0, 150, value > 0 ? '#ffffff' : '#37e0b0', 'center', 900);
  ctx.restore();
  // Start lights.
  for (let i = 0; i < 3; i += 1) {
    ctx.fillStyle = value <= 3 - i ? '#ff2e4d' : 'rgba(255,255,255,0.22)';
    ctx.beginPath();
    ctx.arc(WIDTH / 2 - 56 + i * 56, 150, 21, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 3;
    ctx.stroke();
  }
}

function drawRace() {
  drawScene(ctx, WIDTH, HEIGHT, game);
  drawPlayerKart();
  drawParticles(ctx, game.particles);
  if (game.flash > 0) {
    ctx.fillStyle = `rgba(255,244,180,${game.flash * 0.5})`;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.strokeStyle = `rgba(255,233,94,${game.flash})`;
    ctx.lineWidth = 4;
    for (let i = 0; i < 5; i += 1) {
      const x = 180 + i * 230 + Math.sin(game.time * 31 + i) * 24;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x - 34, 150);
      ctx.lineTo(x + 8, 150);
      ctx.lineTo(x - 46, 320);
      ctx.stroke();
    }
  }
  drawHUD();
  if (game.goFlash > 0) {
    text('GO!', WIDTH / 2, HEIGHT * 0.44, 120, '#37e0b0', 'center', 900);
  }
}

function drawPause() {
  drawScene(ctx, WIDTH, HEIGHT, game);
  drawPlayerKart();
  ctx.fillStyle = 'rgba(4,8,20,0.58)';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  text('PAUSED', WIDTH / 2, 190, 64, '#ffffff', 'center', 900);
  button(WIDTH / 2 - 190, 262, 380, 64, 'RESUME', () => { game.screen = 'race'; });
  button(WIDTH / 2 - 190, 344, 380, 64, 'RESTART RACE', () => startRace(game.trackIndex, game.mode));
  button(WIDTH / 2 - 190, 426, 380, 64, sound.muted ? 'SOUND: OFF' : 'SOUND: ON', () => {
    sound.unlock();
    sound.toggleMute();
  });
  button(WIDTH / 2 - 190, 508, 380, 64, 'QUIT TO MENU', () => { game.screen = 'menu'; sound.silenceEngine(); });
}

function drawPodiumKarts(order, baseY, scale = 1) {
  const heights = [150, 104, 72];
  const slots = [1, 0, 2]; // draw order: 2nd, 1st, 3rd left to right
  const xs = [WIDTH / 2 - 250 * scale, WIDTH / 2, WIDTH / 2 + 250 * scale];
  slots.forEach((placeIndex, slot) => {
    const row = order[placeIndex];
    if (!row) return;
    const x = xs[slot];
    const h = heights[placeIndex] * scale;
    const grad = ctx.createLinearGradient(x, baseY - h, x, baseY);
    grad.addColorStop(0, placeIndex === 0 ? '#ffd23c' : placeIndex === 1 ? '#cfd6e4' : '#e09a5a');
    grad.addColorStop(1, placeIndex === 0 ? '#c9930a' : placeIndex === 1 ? '#8b95a9' : '#9a5f30');
    ctx.fillStyle = grad;
    roundRect(ctx, x - 105 * scale, baseY - h, 210 * scale, h, 10);
    ctx.fill();
    text(String(placeIndex + 1), x, baseY - h / 2, 54 * scale, 'rgba(20,16,4,0.75)', 'center', 900);
    const bounce = Math.abs(Math.sin(game.time * 3.4 + placeIndex)) * 9 * scale;
    drawKart(ctx, x, baseY - h - bounce, (placeIndex === 0 ? 238 : 204) * scale, RACERS[row.index], {
      time: game.time,
      flame: placeIndex === 0 ? 2 : 0,
      star: placeIndex === 0,
    });
    text(row.name, x, baseY + 30 * scale, 25 * scale, '#ffffff', 'center', 900);
  });
}

function drawResults() {
  drawScene(ctx, WIDTH, HEIGHT, game);
  ctx.fillStyle = 'rgba(4,8,20,0.55)';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  drawParticles(ctx, game.particles);
  const results = game.results;
  const headline = game.mode === 'trial'
    ? `TIME TRIAL — ${formatTime(results.raceTime)}`
    : results.playerPlace === 1 ? '🏆 YOU WIN!' : `FINISHED ${ordinal(results.playerPlace).toUpperCase()}`;
  text(headline, WIDTH / 2, 64, 52, results.playerPlace === 1 ? '#ffe95e' : '#ffffff', 'center', 900);
  text(`${game.track.name} · best lap ${formatTime(results.bestLap)} · race ${formatTime(results.raceTime)}`,
    WIDTH / 2, 106, 19, 'rgba(255,255,255,0.88)', 'center', 700);
  drawPodiumKarts(results.order, 452, 0.92);
  // Full classification on the left, championship on the right (GP).
  panel(34, 140, 318, 42 + results.order.length * 27, 0.66);
  text('CLASSIFICATION', 193, 164, 16, 'rgba(255,255,255,0.75)', 'center', 900);
  results.order.forEach((row, i) => {
    const y = 196 + i * 27;
    if (row.index === 0) {
      ctx.fillStyle = 'rgba(55,224,176,0.3)';
      roundRect(ctx, 44, y - 12, 298, 24, 7);
      ctx.fill();
    }
    ctx.fillStyle = RACERS[row.index].body;
    roundRect(ctx, 52, y - 8, 16, 16, 4);
    ctx.fill();
    text(`${row.place}. ${row.name}`, 78, y, 17, '#ffffff', 'left', row.index === 0 ? 900 : 700);
    text(formatTime(row.time), 332, y, 16, 'rgba(255,255,255,0.85)', 'right', 700);
  });
  if (game.mode === 'gp') {
    const standings = gpStandings();
    panel(WIDTH - 352, 140, 318, 42 + standings.length * 27, 0.66);
    text(`CHAMPIONSHIP · RACE ${game.gpRace + 1}/3`, WIDTH - 193, 164, 16, '#ffe95e', 'center', 900);
    standings.forEach((row, i) => {
      const y = 196 + i * 27;
      if (row.index === 0) {
        ctx.fillStyle = 'rgba(255,210,60,0.25)';
        roundRect(ctx, WIDTH - 342, y - 12, 298, 24, 7);
        ctx.fill();
      }
      ctx.fillStyle = RACERS[row.index].body;
      roundRect(ctx, WIDTH - 334, y - 8, 16, 16, 4);
      ctx.fill();
      text(`${i + 1}. ${row.name}`, WIDTH - 308, y, 17, '#ffffff', 'left', row.index === 0 ? 900 : 700);
      text(`${row.points} pts`, WIDTH - 54, y, 16, '#ffe95e', 'right', 800);
    });
  }
  const gpDone = game.mode === 'gp' && game.gpRace >= 2;
  const nextLabel = game.mode === 'gp'
    ? (gpDone ? 'FINAL PODIUM →' : `NEXT: ${TRACKS[game.gpRace + 1].name.toUpperCase()} →`)
    : 'RACE AGAIN';
  button(WIDTH / 2 - 350, 612, 330, 66, nextLabel, () => {
    if (game.mode === 'gp') {
      if (gpDone) {
        game.screen = 'podium';
        sound.fanfare();
        spawnParticles(WIDTH / 2, 220, 160, {
          colours: ['#37e0b0', '#ffd23c', '#ff5d73', '#6fd8ff', '#ffffff'],
          speed: 460, vy: -180, size: 10, life: 2, shape: 'rect', gravity: 500,
        });
      } else {
        game.gpRace += 1;
        startRace(game.gpRace, 'gp');
      }
    } else {
      startRace(game.trackIndex, game.mode);
    }
  }, { size: 23 });
  button(WIDTH / 2 + 20, 612, 330, 66, 'MAIN MENU', () => { game.screen = 'menu'; });
}

function drawFinalPodium() {
  drawScene(ctx, WIDTH, HEIGHT, game);
  ctx.fillStyle = 'rgba(4,8,20,0.5)';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  drawParticles(ctx, game.particles);
  const standings = gpStandings();
  const champion = standings[0];
  drawTitle(WIDTH / 2, 86, 0.8);
  text(champion.index === 0 ? '🏆 YOU ARE THE AURORA APEX CHAMPION!' : `${champion.name} TAKES THE CHAMPIONSHIP`,
    WIDTH / 2, 188, 33, '#ffe95e', 'center', 900);
  drawPodiumKarts(standings, 532, 1.02);
  standings.slice(0, 3).forEach((row, i) => {
    const xs = [WIDTH / 2, WIDTH / 2 - 255, WIDTH / 2 + 255];
    text(`${row.points} pts`, xs[i], 592, 20, '#ffe95e', 'center', 900);
  });
  button(WIDTH / 2 - 340, 616, 320, 64, 'NEW GRAND PRIX', () => {
    game.gpPoints = RACERS.map(() => 0);
    game.gpRace = 0;
    startRace(0, 'gp');
  });
  button(WIDTH / 2 + 20, 616, 320, 64, 'MAIN MENU', () => { game.screen = 'menu'; });
}

// ----------------------------------------------------------------- demo

// Deterministic staging for screenshots and headless playtests. Every
// scene is a real race state — same physics, same autopilot — arranged
// at a cinematic moment: grid, pack racing, item chaos, podium.
function stageDemo(scene) {
  const trackIndex = clamp(parseInt(params.get('track') || (scene === 'item' ? '1' : '0'), 10) || 0, 0, 2);
  if (scene === 'grid') {
    setupRace(trackIndex, 'gp');
    game.screen = 'countdown';
    game.countdown = 1.35;
    game.freezeCountdown = true;
    return;
  }
  if (scene === 'podium') {
    setupRace(0, 'gp');
    game.gpRace = 2;
    game.gpPoints = [38, 34, 29, 24, 20, 17, 13, 10, 7, 4, 2, 0];
    game.results = {
      order: RACERS.map((racer, index) => ({
        index, name: racer.name, place: index + 1,
        time: 96 + index * 2.7, points: GP_POINTS[index],
      })),
      playerPlace: 1, bestLap: 31.4, raceTime: 96.2,
    };
    game.screen = 'podium';
    game.position = game.built.trackLength * 0.3;
    spawnParticles(WIDTH / 2, 200, 90, {
      colours: ['#37e0b0', '#ffd23c', '#ff5d73', '#6fd8ff', '#ffffff'],
      speed: 380, vy: -120, size: 9, life: 2.4, shape: 'rect', gravity: 420,
    });
    return;
  }
  // race / item: mid-race pack action on lap 2.
  setupRace(trackIndex, 'gp');
  const race = game.race;
  const total = game.built.trackLength;
  const base = total * (scene === 'item' ? 0.52 : 0.36);
  const offsets = [3600, 2550, 1650, 900, -650, -1350, -2150, -3100, -4200, -5400, -6800];
  const lanes = [-0.5, 0.45, -0.15, 0.62, -0.62, 0.2, -0.35, 0.55, -0.55, 0.1, -0.2];
  let ai = 0;
  for (const kart of race.karts) {
    if (kart.index === 0) {
      kart.dist = base;
      kart.startDist = base - total; // already on lap 2
      kart.offset = scene === 'item' ? -0.3 : 0.25;
      kart.speed = MAX_SPEED * 0.94;
      kart.driftCharge = 0.86;
      kart.drifting = true;
      kart.driftVisual = 0.85;
      if (scene === 'item') {
        kart.shieldTimer = 9;
        kart.boostTimer = 1.4;
        kart.boostTier = 2;
      }
    } else {
      kart.dist = base + offsets[ai];
      kart.startDist = kart.dist - total;
      kart.offset = lanes[ai];
      kart.speed = MAX_SPEED * (0.95 + (ai % 4) * 0.015);
      kart.itemTimer = 999; // staged scene: no surprise thunder drums
      kart.noItems = true;
      if (ai === 2) kart.driftVisual = 0.8;
      if (ai === 4) kart.shieldTimer = 6;
      ai += 1;
    }
    kart.lap = 2;
  }
  race.time = 41.2;
  race.lapStart = 23.4;
  race.bestLap = 17.8;
  race.playerItem = ITEMS.find((i) => i.id === (scene === 'item' ? 'thunder' : 'rocket'));
  if (scene === 'item') {
    game.rockets.push({
      z: race.player.dist + 2600, offset: 0.1, owner: 0,
      target: race.karts[3].index, speed: MAX_SPEED * 1.55, life: 5,
    });
    announce('Seeker Rocket away!', '#ffb37a', 30);
  } else {
    announce('LAP 2 — pack racing!', '#ffffff', 30);
  }
  game.position = ((race.player.dist % total) + total) % total;
  game.playerX = race.player.offset;
  updatePlaces();
  game.screen = 'race';
}

// ---------------------------------------------------------------- input

window.addEventListener('keydown', (event) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) {
    event.preventDefault();
  }
  keys[event.code] = true;
  sound.unlock();
  if (event.code === 'KeyM') sound.toggleMute();
  if (event.code === 'KeyE' || event.code === 'ControlLeft' || event.code === 'ControlRight') {
    if (game.screen === 'race') firePlayerItem();
  }
  if (event.code === 'KeyP' || event.code === 'Escape') {
    if (game.screen === 'race') { game.screen = 'pause'; sound.silenceEngine(); sound.setDrift(false); }
    else if (game.screen === 'pause') game.screen = 'race';
  }
  if (event.code === 'Enter') {
    if (game.screen === 'menu') game.screen = 'select';
    else if (game.screen === 'select') {
      const mode = MODES[game.menuMode];
      if (mode.id === 'gp') { game.gpPoints = RACERS.map(() => 0); game.gpRace = 0; startRace(0, 'gp'); }
      else startRace(game.menuTrack, mode.id);
    }
  }
  if (game.screen === 'select') {
    if (event.code === 'ArrowLeft' || event.code === 'KeyA') game.menuTrack = (game.menuTrack + 2) % 3;
    if (event.code === 'ArrowRight' || event.code === 'KeyD') game.menuTrack = (game.menuTrack + 1) % 3;
    if (event.code === 'ArrowUp' || event.code === 'KeyW') game.menuMode = (game.menuMode + 2) % 3;
    if (event.code === 'ArrowDown' || event.code === 'KeyS') game.menuMode = (game.menuMode + 1) % 3;
  }
});
window.addEventListener('keyup', (event) => { keys[event.code] = false; });

function toCanvas(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / rect.width) * WIDTH,
    y: ((event.clientY - rect.top) / rect.height) * HEIGHT,
  };
}
canvas.addEventListener('pointermove', (event) => { pointer = toCanvas(event); });
canvas.addEventListener('pointerdown', (event) => {
  pointer = toCanvas(event);
  sound.unlock();
  sound.startMusic();
  for (let i = game.buttons.length - 1; i >= 0; i -= 1) {
    const b = game.buttons[i];
    if (pointer.x >= b.x && pointer.x <= b.x + b.w && pointer.y >= b.y && pointer.y <= b.y + b.h) {
      b.action();
      return;
    }
  }
});

// ----------------------------------------------------------------- loop

function assignCarsToSegments() {
  for (const seg of game.built.segments) seg.cars.length = 0;
  for (const kart of game.race.karts) {
    if (kart.index === 0) continue;
    // Karts behind the player sit between camera and player kart;
    // drawing them would fill the screen with a rival's spoiler.
    const behindBy = game.race.player.dist - kart.dist;
    if (behindBy > 120 && behindBy < game.built.trackLength / 2) continue;
    const seg = findSegment(game.built.segments, kart.dist);
    seg.cars.push({
      z: ((kart.dist % game.built.trackLength) + game.built.trackLength) % game.built.trackLength,
      offset: kart.offset,
      racer: kart.racer,
      index: kart.index,
      speed: kart.speed,
      steerVisual: kart.steerVisual,
      driftVisual: kart.driftVisual,
      driftCharge: kart.driftCharge,
      boostTimer: kart.boostTimer,
      shieldTimer: kart.shieldTimer,
      starTimer: kart.starTimer,
      braking: kart.braking,
    });
  }
}

function updateMenuDemo(dt) {
  // Slow autopilot cruise behind the menus on the aurora circuit.
  if (!game.race || game.screen === 'menu' && game.menuRaceTrack !== 0) {
    setupRace(0, 'gp');
    game.menuRaceTrack = 0;
    const race = game.race;
    race.karts.forEach((kart, i) => {
      kart.dist = game.built.trackLength * 0.22 + (i - 4) * 900;
      kart.startDist = kart.dist;
      kart.offset = [-0.5, 0.4, -0.1, 0.6, 0, -0.6, 0.25, -0.3, 0.5, -0.45, 0.15, -0.2][i];
      kart.speed = MAX_SPEED * 0.72;
    });
    race.player.speed = MAX_SPEED * 0.74;
  }
  const race = game.race;
  for (const kart of race.karts) {
    const seg = findSegment(game.built.segments, kart.dist + 1000);
    kart.offset = clamp(kart.offset + clamp(clamp(seg.curve * 0.15, -0.65, 0.65) - kart.offset, -1, 1) * dt * 1.4, -0.9, 0.9);
    kart.dist += kart.speed * dt;
    kart.driftVisual = Math.abs(seg.curve) > 2.6 ? Math.sign(seg.curve) * 0.7 : 0;
  }
  game.position = ((race.player.dist % game.built.trackLength) + game.built.trackLength) % game.built.trackLength;
  game.playerX = race.player.offset;
  const seg = findSegment(game.built.segments, race.player.dist);
  game.skyOffset += seg.curve * dt * 0.4;
  updatePlaces();
}

let lastTimestamp = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - lastTimestamp) / 1000);
  lastTimestamp = now;
  dt *= timeScale;
  game.time += dt;
  game.buttons = [];
  game.shake = Math.max(0, game.shake - dt * 46);
  game.flash = Math.max(0, game.flash - dt * 1.6);
  game.goFlash = Math.max(0, (game.goFlash || 0) - dt);
  updateParticles(dt);
  sound.updateMusic();

  if (game.screen === 'menu' || game.screen === 'help' || game.screen === 'select') {
    updateMenuDemo(dt);
    assignCarsToSegments();
    if (game.screen === 'menu') drawMenu();
    else if (game.screen === 'help') drawHelp();
    else drawSelect();
    return;
  }

  if (game.screen === 'countdown') {
    if (!game.freezeCountdown) {
      game.countdown -= dt;
      const value = Math.ceil(game.countdown);
      if (value < game.lastCountdownBeep && value >= 1) {
        game.lastCountdownBeep = value;
        sound.countdownBeep(false);
      }
      // Revving bounce while the lights count down.
      const rev = keys.ArrowUp || keys.KeyW || game.autopilot;
      game.race.player.speed = rev ? MAX_SPEED * 0.06 : 0;
      if (game.countdown <= 0) {
        game.screen = 'race';
        game.goFlash = 0.9;
        sound.countdownBeep(true);
        announce('GO!', '#37e0b0', 1);
      }
    }
    assignCarsToSegments();
    drawCountdown();
    return;
  }

  if (game.screen === 'race') {
    const steps = Math.max(1, Math.round(timeScale));
    for (let i = 0; i < steps; i += 1) updateRace(dt / steps);
    assignCarsToSegments();
    drawRace();
    return;
  }

  if (game.screen === 'pause') {
    assignCarsToSegments();
    drawPause();
    return;
  }

  if (game.screen === 'results') {
    assignCarsToSegments();
    drawResults();
    return;
  }

  if (game.screen === 'podium') {
    assignCarsToSegments();
    drawFinalPodium();
  }
}

// Boot: demo scene if requested, otherwise the self-racing title.
setupRace(0, 'gp');
if (demoScene) stageDemo(demoScene);
else game.screen = 'menu';

// Headless playtest hooks: read state, force situations, verify systems
// without a human at the keyboard. Harmless in normal play.
window.__aurora = {
  game,
  snapshot() {
    const race = game.race;
    return {
      screen: game.screen,
      mode: game.mode,
      track: game.track.name,
      time: race ? race.time : 0,
      player: race ? {
        place: race.player.place,
        lap: race.player.lap,
        speed: Math.round(race.player.speed),
        dist: Math.round(race.player.dist),
        item: race.playerItem ? race.playerItem.id : null,
        finished: race.player.finished,
      } : null,
      karts: race ? race.karts.length : 0,
      bestLap: race ? race.bestLap : null,
    };
  },
  startRace,
  giveItem(id) {
    game.race.playerItem = ITEMS.find((i) => i.id === id) || ITEMS[0];
    return game.race.playerItem.id;
  },
  fireItem() { firePlayerItem(); },
  teleport(fraction) {
    const player = game.race.player;
    player.dist = player.startDist + game.built.trackLength * fraction;
    game.position = ((player.dist % game.built.trackLength) + game.built.trackLength) % game.built.trackLength;
  },
  setAutopilot(on) { game.autopilot = Boolean(on); },
};
requestAnimationFrame(frame);
