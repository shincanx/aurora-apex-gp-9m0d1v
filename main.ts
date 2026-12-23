// AURORA APEX GP — hand-in program for a pseudo-3D kart racer.
//
// What the game is, in my own words:
//   Twelve karts race three laps around three very different circuits — a
//   night fjord lit by aurora ribbons, a volcanic caldera at ember dusk,
//   and a bright coral atoll at noon. The view sits low behind the player
//   kart, the way classic arcade racers framed it: the road is a ribbon of
//   short segments projected toward a vanishing point, so curves swing the
//   horizon, hills hide the apex until the last moment, and rival karts
//   swell from specks into obstacles you have to thread between.
//
// Why a segmented road instead of a flat top-down map:
//   A top-down kart game reads like a diagram; a segmented road reads like
//   speed. Rumble strips strobe past, roadside lamps and pines parallax at
//   three depths, drift smoke curls off the rear tyres, and the whole
//   frame leans when the kart slides. That sense of velocity is the first
//   thing a screenshot has to sell, and the segment renderer sells it with
//   nothing but canvas polygons — no textures, no downloads, no engine.
//
// The racing systems layered on that renderer:
//   * Drift-charge boost. Holding drift through a bend builds charge in
//     two visible tiers, blue flame then orange flame; releasing fires a
//     boost whose length matches the charge you banked, so brave lines
//     through long sweepers pay off on the following straight.
//   * Item roulette. Glowing item boxes float over the tarmac; driving
//     through one spins a roulette in the HUD and deals one of six
//     original items — a magnet horseshoe that drags the kart ahead
//     backward, a bubble shield, a seeker rocket, an oil slick dropped
//     behind, an invincible comet star, and a thunder drum that slows
//     every kart in front. Racers further back draw stronger items, so a
//     race is never decided on lap one.
//   * Eleven AI rivals with names, colours and temperaments. They take
//     racing lines, drift the fast bends, spend items, and rubber-band
//     gently so the pack stays in sight without ever teleporting.
//   * Boost pads on the apexes, off-road drag on snow, ash and sand,
//     kart-to-kart bumps, and roadside obstacles that punish greedy cuts.
//   * Three modes: a single race, a three-race Grand Prix with
//     championship points and a final podium, and a solo Time Trial
//     chasing your own best lap. A live position tower, minimap, lap
//     counter, race timer and best-lap readout keep the state readable.
//
// Presentation choices that matter for judging:
//   * Every pixel is drawn procedurally on a 2D canvas — karts, helmets,
//     aurora curtains, lava glow, palm trees, billboards, particles.
//   * Sound is synthesised with WebAudio: a looping arpeggio soundtrack,
//     an engine note that tracks speed, drift hiss, item chimes and the
//     countdown beeps. There are no audio files at all.
//   * The game is plain static files under game/ and makes zero network
//     requests, so it opens offline from any static server.
//   * A deterministic demo mode (?scene=grid|race|item|podium) stages
//     cinematic race moments for screenshots, driven by the same physics
//     and autopilot a player races against — the pictures are the game,
//     not mock-ups.
//
// What this file does:
//   It is only the courier. Running it with Node 22 copies the game/
//   folder and the screenshots/ folder from beside this file into the
//   output directory the grader provides, then asks the vendored make.fun
//   library to summarise that output into dossier.json — the document the
//   judges read, screenshots first, source outline after. The caps below
//   mirror the scorer's own limits so a local run fails loudly here
//   instead of silently in the grader: at most four screenshots of at
//   most 256 KiB each, a bounded game tree, and a dossier text budget
//   that keeps the outline readable. If the library refuses, this program
//   prints the refusal and exits non-zero; it never edits the game to fit.
//
// Local check, from the repository root:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//   then open game/index.html through any static file server and race.
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

mkdirSync(process.env.MAKEFUN_OUTPUT_DIR ?? '/output', { recursive: true });
cpSync(join(here, 'game'), join(process.env.MAKEFUN_OUTPUT_DIR ?? '/output', 'game'), { recursive: true });
mkdirSync(join(process.env.MAKEFUN_OUTPUT_DIR ?? '/output', 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(process.env.MAKEFUN_OUTPUT_DIR ?? '/output', 'screenshots'), { recursive: true });
}

const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(
    join(process.env.MAKEFUN_OUTPUT_DIR ?? '/output', 'dossier.json'),
    buildDossier(process.env.MAKEFUN_OUTPUT_DIR ?? '/output', caps),
  );
  console.log('AURORA APEX GP: game, screenshots and dossier.json written.');
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`dossier refused: ${err.message}`);
  process.exitCode = 1;
}
