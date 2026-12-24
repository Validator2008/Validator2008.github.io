# Shardfall

A vertical-scrolling sibling of [Shard Drift](../shard-drift/README.md). You fly up through a falling mineral belt with the same four fighters, super powers, rocks, aliens, buoys and pickups. Everything falls towards you, and you shoot it head-on.

Play it at `/games/shardfall/`.

## How to play

| Action | Keyboard | Touch |
|---|---|---|
| Fly | `←↑↓→` or `WASD` | drag anywhere: the ship follows your finger |
| Fire | `Space` (hold) | fires on its own while you touch the arena |
| Ship power | `Q` | **Power** |
| Nuke / missiles / death ray | `1` / `2` / `3` | **Nuke** / **Missile** / **Ray** |
| Pause | `Esc` or `P` | **II** |
| Sound on/off | `M` | none |

- **Sectors:** each sector lasts 40 seconds of rocks. When they've passed or been cleared, you get a bonus of 500 × the sector number, and the next sector starts with a new planet or star in the backdrop. Rocks fall faster and come more often each sector.
- **Lives:** three, plus one every 20,000 points. After a crash you return at the bottom with 2 seconds of invulnerability.
- **Streaks:** kills within 2 seconds of each other raise the multiplier by 0.5 every 4 kills, up to ×3.
- **Best score** is kept in the browser. There's no online leaderboard yet.

## What's in the belt

- **Rocks:**
  - **Sizes and points:** large rocks (30 points) split into two mediums (75), which split into two smalls (150).
  - **Materials** are the same as in Shard Drift: stone, iron, copper, diamond, uranium (from sector 2) and obsidian (from sector 3).
  - **Diamonds** take two hits and score ×1.5. Every sector has at least one.
  - **Uranium** leaves a radioactive cloud that drifts down for 5 seconds and is lethal to touch.
  - **Edges:** rocks bounce off the side walls and leave at the bottom.
- **Buoys:**
  - **Contents:** a nuke, rapid fire, missiles or a death ray, with an 11-second timer.
  - **Collect** one by flying into it.
  - **Shoot** one and it blows up, breaking rocks within 90 units and hurting you if you're close.
  - **Timer:** when it runs out, the buoy blows up anyway.
- **Pickups:**
  - **Electric shield:** soaks one hit.
  - **Kinetic halo:** three diamonds orbit you, and each one smashes a rock, bolt or mine it touches.
  - **Energy shards:** broken rocks may drop one (35% of large rocks, 25% of medium, 15% of small). Each charges your power +3%.
- **Weapons:**
  - **Nuke (up to 3):** a fire ring sweeps the screen from your ship and destroys everything it reaches.
  - **Missiles (up to 6):** a pair of homing missiles, each locked on one of the two nearest targets.
  - **Death ray (up to 2):** charges for 0.7 seconds, then a beam straight up for 1.6 seconds burns through everything in its column.
  - **Rapid fire (10 seconds):** a three-way spread at 20 shots a second.
- **Aliens** (from sector 2, one at a time):
  - **Hunter:** comes down, strafes and fires aimed bolts. It takes three hits.
  - **Scavenger:** goes for a buoy, pulls it in with its tractor beam and flees, its hull turning red. Shoot it down and it drops the buoy, which can't be shot for 1.2 seconds, so you can grab it.
  - **Saboteur** (from sector 3): crosses the screen and plants five proximity mines. A mine wakes when you come within 100 units, blinks red and pulls itself into your ship. The shield or a halo diamond stops it. Mines can be shot.

## Ship powers

The meter starts at 50%. While you fly it gains 0.5% a second (the Corsair 1%), plus each ship's own rewards. These use the same rules and numbers as Shard Drift's balance from December 2026.

| Ship | Power | What it does | Charges on |
|---|---|---|---|
| **Talon** | Sentinels | Two auto-turrets land either side of you and pick off targets for 8 seconds (10 rounds each) | 5 gun hits in a row +4% (rapid fire doesn't count), a kill 320+ units away +2%, an alien shot down +10% |
| **Wraith** | Chrono Drive | The world slows to a quarter speed for 10 seconds; you, your shots and missiles don't | Flying above 65% of top speed +0.5%/s, a near miss within 36 units at speed +6% (within 8: +12%), a kill at top speed +3% |
| **Mantis** | Gravity Crush | Drags up to 10 targets within 200 units onto a ring round the hull for 1 second, then a plasma shockwave hits each and flings the rest out | A kill within 100 units +3% (within 50: +6%), a halo kill +5%, the shield absorbing a hit +15%, 4+ rocks within 150 units +1%/s |
| **Corsair** | Phantom Shift | Time stops for 3 seconds. You pass through everything while your specter marks the 10 nearest targets, and each takes a hit when time returns | A buoy +20% (+10% more with under 3 seconds left), a shield +12%, a halo +12% |

Each reward shows as a popup in the power's colour, as in Shard Drift. The Wraith's gap threading isn't in this game.

## How it's built

- **[game.js](game.js)** holds everything specific to Shardfall: the tuning (`TUNE`, `POWERS`), the rules, the drawing of the play, the HUD, input and the title and game-over screens. Play runs on a fixed 1/120-second step. The arena is 600 × 900 units, scaled to fit the window.
- **Shared with Shard Drift, imported unchanged:**
  - `ships.js`: ship, missile and sentinel art;
  - `rocks.js`: rock shapes and textures;
  - `aliens.js`: alien ships, bolts, mines and the tractor beam;
  - `nuke.js`: nuke, blast and plasma shapes;
  - `deathray.js`: the ray;
  - `sky.js`: backdrop bodies;
  - `audio.js`: every sound and the music;
  - `config.js`: colours and materials, which also loads `sim.js` for its random generator and crystal outlines.

  Shardfall never writes to any of them.
- **Copied and adapted** from Shard Drift's `game.js`: drawing rocks (texture, lighting and glow), shield, halo, buoys, pickups, shards, the fire ring and fireball, and particles.
- **[index.html](index.html)**: the page, with the site nav and an import map. The map pins Shardfall's `game.js` and the shared Shard Drift modules to one `?v=` stamp. **Bump it whenever `game.js` or any shared Shard Drift module changes**, because Shard Drift's own stamp doesn't cover this page.
- **Icon:** `/images/shardfall-icon.svg`. It's in the Utils menu of every page and in `sitemap.xml`.
