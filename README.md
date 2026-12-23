# Aurora Apex GP

![make.fun](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)
![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/shincanx/aurora-apex-gp-9m0d1v/rank.svg)
![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/shincanx/aurora-apex-gp-9m0d1v/reward.svg)

A pseudo-3D kart racer built for the make.fun bounty
[Make the best kart racer game](https://make.fun/bounty/best-kart-racer-game-20261222-1600).
Twelve karts, three circuits, drift-charge boosts and an item roulette —
rendered with a classic segmented-road engine on a plain 2D canvas.
Every pixel is drawn procedurally and every sound is synthesised with
WebAudio: no images, no audio files, no libraries, no network requests.

## Circuits

- **Aurora Fjord** — night ice under aurora curtains, pine forest, lamp glow.
- **Ember Caldera** — ash straights and torchlight beneath a breathing volcano.
- **Coral Atoll** — turquoise noon, leaning palms and beach umbrellas.

## Modes

- **Grand Prix** — all three circuits in order, championship points
  (15-12-10-8-6-5-4-3-2-1), final podium.
- **Single Race** — one circuit, twelve karts, three laps.
- **Time Trial** — solo against your own best lap.

## How to play

| Action | Keys |
| --- | --- |
| Steer | ← → or A / D |
| Accelerate | ↑ or W |
| Brake | ↓ or S |
| Drift | Shift or Space (hold through bends, release to boost) |
| Use item | E or Ctrl |
| Pause | P or Esc |
| Mute | M |

Menus are clickable with the mouse, and Enter starts a race from the
select screen.

Drifting builds charge in two tiers — blue flame, then orange — and
releasing fires a boost sized by the charge you banked. Drive through
glowing `?` item boxes to spin the roulette: racers further back draw
stronger items, so a race is never decided on lap one.

## Items

- **Bubble Shield** — a soap-bright bubble that eats one hit.
- **Oil Slick** — a glossy trap dropped for whoever follows.
- **Magnet Horseshoe** — drags the kart ahead backward toward you.
- **Seeker Rocket** — homes in on the next kart up the road.
- **Thunder Drum** — one drumbeat slows every kart ahead.
- **Comet Star** — invincible, sparkling, and very fast.

Eleven AI rivals (Vega, Orion, Mira, Koda, Sable, Juno, Pyro, Luna,
Bram, Nixie and Otto) take racing lines, drift the fast bends, spend
items and rubber-band gently so the pack stays in sight. Boost pads
hide on apexes; snow, ash and sand punish greedy cuts; bumping rivals
trades speed, unless you are a comet.

## Run it

Serve the `game/` folder with any static file server and open
`index.html`, for example:

```sh
cd game && python3 -m http.server 8000
# then open http://localhost:8000
```

Deterministic demo scenes stage cinematic race moments (the same
physics and autopilot a player races against):

- `?scene=race&track=0` — pack racing on Aurora Fjord
- `?scene=grid&track=0` — grid start and countdown
- `?scene=item&track=1` — item action on Ember Caldera
- `?scene=podium` — Grand Prix championship podium

## Layout

- `main.ts` — hand-in program: copies `game/` and `screenshots/` to the
  output directory and writes `dossier.json` via the vendored library.
- `vendor/makefun-game.ts` — make.fun kit library, unchanged.
- `game/index.html` — static entry page, fully offline.
- `game/js/tracks.js` — circuit definitions, racer roster, item catalogue.
- `game/js/engine.js` — pseudo-3D segment renderer and procedural art.
- `game/js/audio.js` — WebAudio music and sound effects, all synthesised.
- `game/js/main.js` — race simulation, AI, items, menus and HUD.
- `screenshots/` — four 1280×720 captures from the running game.

## License

MIT — see [LICENSE](LICENSE).
