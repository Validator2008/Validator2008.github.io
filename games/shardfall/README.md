# Shardfall

A vertical-scrolling sibling of [Shard Drift](../shard-drift/README.md). You fly up through a falling mineral belt with the same four fighters, super powers, rocks, aliens, buoys and pickups. Everything falls towards you, and you shoot it head-on.

Play it at `/games/shardfall/`. The about page, `/games/shardfall/about/`, introduces the game before you play. It's where the home page's "Current vibe project" card leads, and its **Play** buttons open the game, as with Shard Drift.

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
- **Starting kit:** every run starts with one nuke and a pair of homing missiles. Shard Drift starts with neither. More come from buoys as usual.
- **Streaks:** kills within 2 seconds of each other raise the multiplier by 0.5 every 4 kills, up to ×3.
- **Best score** is kept in the browser. Every finished run also goes to Shardfall's own global leaderboard (see below).

## Leaderboard

Shardfall has its own board, separate from Shard Drift's: its own table, scores, pilot names and player ids. It works the same way:

- **Your pilot:** your first accepted run gives you a random pilot name, such as "Falling Spark 17". The browser keeps a random player id for Shardfall (`shardfall.player`), apart from Shard Drift's, and it's never shown.
- **The game-over screen** sends your score, then shows "You fly as … · best · #place" with **Edit name** and the top 5. A score that couldn't be sent because you were offline is kept and sent after your next run.
- **Renaming:** letters of any script and digits, single spaces, 1–20 characters, using the same rule as Shard Drift. Names are unique on this board, ignoring case. The same name may also be used on Shard Drift's board.
- **The top 10** is beside the arena on wide screens. **Leaderboard** on the title and game-over screens, and **Full leaderboard** beside the arena, open the top 100.
- **Protection against made-up scores** works as in Shard Drift:
  - **Run tickets:** a run gets a ticket from the server when it launches, and a score is only accepted with an unused ticket.
  - **Points cap:** the score must be under 25,000 + 3,000 points per second since the ticket was issued. A bot that can't die makes about 1,000 a second.
  - **Consistency checks:** the score has to match what it's made of. The run sends `stats`: the sector reached and sectors cleared, rocks and diamonds by size, each alien type shot down, mines and buoys shot. The server checks:
    - the points against the kills at ×1 to ×3;
    - 40 seconds per sector cleared;
    - no more rocks, aliens, mines or buoys than the run's length allows.

    A refused run is kept with its reason for review.
- **Backend:** [supabase/leaderboard.sql](supabase/leaderboard.sql), run once in the same Supabase project, after Shard Drift's script. It creates:
  - the tables `shardfall_leaderboard` and `shardfall_runs`;
  - the functions `shardfall_start_run`, `shardfall_submit_score`, `shardfall_set_pilot_name`, `shardfall_run_cap` and `shardfall_run_consistent`.

  It reuses `clean_pilot_name()`. The file has queries for tuning the cap and reviewing refused runs.
- **Keeping it in step:** if the scoring in `game.js` changes, update `shardfall_run_consistent()` to match: points, sector bonus, streak, spawn gaps, alien timing, mines per pass and buoy timing.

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
  - **Rapid fire (10 seconds):** a three-way spread of pink energy bolts at 20 shots a second. Each bolt has a white-hot head, a fading plume and a crackle of lightning (held still for reduced motion).
- **Aliens** (from sector 2, one at a time):
  - **Hunter:** comes down, strafes and fires aimed bolts. It takes three hits.
  - **Scavenger:** goes for a buoy, pulls it in with its tractor beam and flees, its hull turning red. Shoot it down and it drops the buoy, which can't be shot for 1.2 seconds, so you can grab it.
  - **Saboteur** (from sector 3): crosses the screen and plants five proximity mines, none closer than 30 units to a wall, so the plain gun can reach every one from the wall. A mine wakes when you come within 100 units, blinks red and pulls itself into your ship. The shield or a halo diamond stops it. Mines can be shot.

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
- **[leaderboard.js](leaderboard.js)** is the Supabase client: plain `fetch`, the publishable key, and `runStats()`. **[leaderboard-ui.js](leaderboard-ui.js)** holds the game-over board, the name editor, the top 10 beside the arena and the top-100 dialog. Both are ES modules and put nothing on `window`.
- **[game.css](game.css)** holds the game's own styles (arena, screens, side panel, board), shared by the game page and the lab. Each page defines the colour variables.
- **[lab/index.html](lab/index.html)**: the lab, at `/games/shardfall/lab/`, for trying changes on the live game.
  - **Not for visitors:** `noindex`, and it isn't in the nav or the sitemap.
  - **Mounting:** it calls `mount(root, { lab: true })`. In lab mode the game has no leaderboard (nothing is sent to Supabase) and saves nothing to the browser (best score, ship). It also returns `lab` hooks: the live `TUNE` and `POWERS` tables, time speed, ship choice, pause, and spawning rocks, aliens, buoys and pickups.
  - **Status:** score, sector, power, weapons and object counts, updated live.
  - **Run:** ship, launch, pause and end; speed from 0.1× to 2×; sector up, down or ended now.
  - **Cheats:** god mode, endless power, full weapons; fill, use or empty the meter; give any weapon, shield, halo or an extra ship.
  - **Spawn:** rocks of any size and material, each alien, falling buoys and pickups; clear the screen.
  - **Tuning:** every number in `TUNE` and `POWERS`, with a filter. Changed values are highlighted. **Copy changes** lists them as `TUNE.gun.rapidRate: 20 → 40`, ready to apply in `game.js`. **Keep in this browser** stores them (`shardfall.lab.tune`) for the next visit.
  - **Version stamp:** its import map and `game.css` link carry the same `?v=` stamp as the game page: bump them together.
- **[index.html](index.html)**: the page, with the site nav and an import map. The map pins Shardfall's own modules and the shared Shard Drift modules to one `?v=` stamp. **Bump it whenever any Shardfall module or shared Shard Drift module changes**, because Shard Drift's own stamp doesn't cover this page. The same stamp is on the `game.css` link, the lab page and the about page's import map.
- **Icon:** `/images/shardfall-icon.svg`. It's in the Utils menu of every page and in `sitemap.xml`.
- **[about/index.html](about/index.html)**: the about page, built like Shard Drift's.
  - It has the hero, the four ships and their powers, the rocks, the aliens, the gear, and a closing **Play** button.
  - Its screenshots (`about/hero.jpg`, `about/power-*.jpg`) are taken from the game.
  - Its ship and alien tiles are drawn live by `ships.js` and `aliens.js`, through an import map on Shardfall's stamp, so bump that too.
  - **Keep it in step with game changes,** like this README.
