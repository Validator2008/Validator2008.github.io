# Shard Drift

A single-player arcade game in the browser. You fly one of four copper-and-gunmetal fighters through an endless mineral belt,  breaking up drifting rocks, shooting down alien ships, collecting the buoys they drop to arm nukes or overclock your gun, picking up electric shields and kinetic halos from broken diamonds, and filling a repair meter to earn back lost ships.

- **Live route:** [`/games/shard-drift/`](https://www.ilyasakharov.com/games/shard-drift/), linked from the **Utils** menu on every page of the site.
- **About page:** [`/games/shard-drift/about/`](https://www.ilyasakharov.com/games/shard-drift/about/), a marketing one-pager for players, linked from the line under the game.
- **Stack:** plain HTML, CSS and JavaScript with Canvas 2D and the Web Audio API. No build step, no dependencies.
- **Assets:** all artwork is drawn in code and all sound is synthesised at runtime (see [CREDITS.md](CREDITS.md)).

## Contents

1. [How to play](#1-how-to-play)
2. [Game rules](#2-game-rules)
3. [Architecture](#3-architecture)
4. [Technical overview](#4-technical-overview)
5. [Tuning reference](#5-tuning-reference)

---

## 1. How to play

### Goal

Break every rock fragment in the wave to move on to the next one. Score as many points as you can before you lose your last ship.

### Controls

| Action | Keyboard | Touch |
|---|---|---|
| Rotate left / right | `←` `→` or `A` `D` | **Left** / **Right** (hold) |
| Thrust | `↑` or `W` | **Thrust** (hold) |
| Fire | `Space`, one shot per press (hold for a stream with rapid fire) | **Fire**, one shot per tap (hold with rapid fire) |
| Use a nuke | `1` | **Nuke** button (also in the score bar on desktop) |
| Launch a homing missile | `2` | **Missile** button (also in the score bar on desktop) |
| Fire the death ray | `3` | **Ray** button (also in the score bar on desktop) |
| Use your ship's power, once charged | `Q` | the power's button above **Thrust** and **Fire** (**Sentinels** for the Talon, **Chrono** for the Wraith, **Gravity** for the Mantis, **Phantom** for the Corsair); on desktop you can also click its meter in the score bar |
| Pause / resume | `Esc` | **Pause** |
| Switch all sound off / on | `M` | **Silent** (top-right corner of the arena) |
| Full view on / off | `F` | **⛶** (top-left corner of the arena) |

There's no brake: to slow down, turn and thrust the other way. `↓` and `S` do nothing in play, and the game swallows them so the page doesn't scroll under you.

- **Keyboard focus:** the game only reads the keyboard while it has focus. Click the arena if you see the "Click the arena to use the keyboard" hint. Outside the game, Space and the arrow keys scroll the page as usual.
- **Touch:** the touch buttons appear on touch screens. You can hold Left/Right, Thrust and Fire at the same time.

### Screens

- **Ready:** in two columns on a wide arena. On the left: the title, a short animation of your ship at work, the ship picker, **Play** and **Rules & guide**. On the right: a **Controls** panel (one control per line, keys on the left, what they do on the right, with the chosen ship's power under **Ship power**) above the global top 10. The controls' keys share one column, as wide as the widest. Below 760px the top 10 moves onto the page and the columns tighten; below 600px the ship animation goes; below 560px they stack, with the controls in two columns; and small touch screens drop the controls panel.
  - **Choose your ship:** four animated tiles, each showing a ship with its engines lit, nav lights blinking and both missiles aboard; the selected one also shows its gun glowing. Click or tap a tile, or use the arrow keys once a tile has focus. Your choice is remembered for next time, and the animation above the guide shows it. On small screens the tiles take that animation's place.

    | Ship | Role | Look |
    |---|---|---|
    | **Talon** (default) | strike fighter | a swept copper arrowhead with a gunmetal spine, twin forward cannons, an angular canopy and red/green wingtip lights |
    | **Wraith** | needle interceptor | a long copper needle on graphite delta wings with canards, serrated wing edges, pulsing cyan energy seams and a twin-rail gun |
    | **Mantis** | heavy brawler | two heavy copper mandible arms with inward hooks and hazard chevrons round an armoured core, a red visor slit and a glowing energy-coil gun |
    | **Corsair** | stealth raider | forward-swept dark wings with copper facets and wingtip gun pods, a faceted fuselage and orange afterburners |

  - **Same flight and guns:** all four fly, shoot and take hits exactly the same (same speed, guns and hit radius).
  - **Ship powers:** each design has a super power of its own, charged in play and used with `Q` (see 2.16). The **Talon** has **Sentinels**, the **Wraith** has **Chrono Drive**, the **Mantis** has **Gravity Crush** and the **Corsair** has **Phantom Shift**. The controls guide names the chosen ship's power.
  - **Fixed for the run:** the ship can only be picked here or on the Run over screen, before a new run. There's no picker while you play or pause.
  - **Title music:** an alien action theme plays on the title screen. Browsers only allow sound after you interact with the page, so it starts on your first click, tap or key press anywhere (except on **Play**, which goes straight into the game). It fades out when the game starts.
  - **♪ Music** in the top-right corner of the title screen turns it on or off, and the choice is remembered. Game sound effects aren't affected.
  - **Global top 10:** the leaderboard's top 10 sits under the controls panel, beside the title (top 8 on shorter arenas). On smaller screens it appears on the page under the game instead, while the title screen is showing. **View top 100** opens the full board (see 2.18).
  - **Rules & guide** drops down a panel with this document. Its contents links jump within the panel, and `Esc`, **Close** or a click outside closes it.
- **In play:** the score bar shows Score, Best, Wave, Lives (with the green repair meter underneath), the active Streak multiplier (with a bar that drains as the streak window runs out), Shield (ON when equipped), Halo (one ◆ per diamond left), Rapid (seconds of rapid fire left) and Nukes. The **Nuke**, **Missile** and **Ray** buttons show how many you have, and the missiles you're carrying are also drawn on your ship's sides. When the score bar is the column beside the arena (wide laptop windows), a **Keys** reminder sits at its foot: every key and what it does, so you don't have to pause to look it up.
- **Cockpit view:** the strip under the arena is a live view from your ship's cockpit, looking along the nose.
  - **What you see:** the rocks, the alien, buoys, shield and halo pickups, your shots, homing missiles, debris and explosions, each where it really is around you.
  - **Direction:** something straight ahead is in the middle. Something at 90° to your left or right is at the edge. Turn the ship and the whole view swings round.
  - **Distance:** things grow as you close in and shrink as they fall behind. Distant ones also sit closer to the horizon and fade into the dark beyond about half the arena's height.
  - **Proximity alert:** on the left of the cockpit view, a fighter-jet-style stack of four lamps in corner brackets, marked **PROX**, shows how close the nearest dangerous object is. The gap is measured edge to edge, from the object to your hull:

    | Lamps | Colour | Word | When |
    |---|---|---|---|
    | 1 | green | CLEAR | nothing within 150 units |
    | 2 | yellow | CAUTION | something within 150 units |
    | 3 | red | WARNING | something within 60 units |
    | 4 | red, blinking fast | COLLISION | something touching you, or on a course to hit you within 1 second at the current speeds |

    - **What counts:** only things that can hurt you: rocks, the alien, Hunter bolts and radioactive clouds. Buoys, shield and halo pickups, your shots and missiles never set it off.
    - **Sounds:** kept quiet and short so they sit under the game.
      - **Yellow:** one soft rising two-note chime as something comes within range, at most once every 4 seconds.
      - **Red:** a muted double beep on entering red, then a softer one every 1.5 seconds while you stay red.
      - **Blinking red:** the panic alarm, a fast warble of two tones alternating about eight times a second, for as long as the collision is coming.
      - Only a rising level sounds, so a lamp flickering at a threshold stays quiet. Coming out of the panic into red doesn't beep straight away.
    - **Readout:** under the word is the gap (**GAP 45**) or, when blinking, the time to impact (**IMPACT 0.8S**).
    - **Collision course:** this uses both your drift and the object's, so flying into a still rock triggers it too, and a rock passing close by but missing doesn't.
    - **Other cases:** the lamps work across the arena's edges, are off while your ship is down, and stay steadily lit instead of blinking under reduced motion (the word still says COLLISION).
  - **Gunsight:** the cyan cross marks your nose. It turns amber, and amber brackets close round the target, when a shot fired now would hit a rock, the alien or a buoy. This allows for your drift and the target's.
  - **Other marks:**
    - a green flight-path marker shows the direction you're actually drifting;
    - red crosshairs show homing missile targets, as on the arena;
    - the compass along the top gives your heading (0° = up on the arena).
  - **Status:** the view's edge glows cyan while you're invulnerable after a respawn and blue with the electric shield. While you have no ship, it shows "Signal lost".
  - It's for information only: the controls and the rules don't change.
- **Backdrop:** every wave plays out in front of a different celestial body, kept dim so it never competes with the rocks.
  - **The twelve:** a rust-red desert world, an ocean world with clouds and city lights on its night side, a banded gas giant with a great storm, a ringed giant, an ice giant, a cratered moon, a lava world, a red giant star, a pulsar sweeping its beams inside a supernova remnant, a comet, an alien cube megastructure with blinking lights, and a black hole with its glowing disc.
  - **Order:** each run visits them in a fresh shuffled order, so no two waves in a row share one. The title screen shows one too.
  - **Change-over:** when a wave starts, the old body fades out and the new one fades in, somewhere away from the middle of the arena.
  - **In the cockpit view:** it hangs low in the sky at its bearing from the middle of the arena. It's infinitely far, so it swings across the view as you turn but never comes closer.
  - It's purely scenery: you fly straight through it and it never hides anything you can hit.
- **Full view:** the **⛶** button in the arena's top-left corner (or `F`) gives the game the whole screen. Press it again to return to the page.
  - **Full screen or window:** it uses true full screen where the browser allows it. Where it doesn't (iPhone Safari, for one), the game fills the browser window instead.
  - **What stays:** the site's header and the page around the game disappear. The score bar stays along the top, and the arena and the cockpit view grow together. The cockpit view always sits under the arena, never over it, so nothing in play is covered. On touch screens the controls stay below or beside them.
  - **Leaving:** leaving full screen from the browser itself (`Esc`, or a swipe on a phone) also ends full view and pauses a run in progress, so the jump in layout costs you nothing. Leaving with the button or `F` doesn't pause.
- **Silent:** during a run, the **Silent** button in the arena's top-right corner (or `M`) switches off every sound, music included. Press it again to bring sound back. It turns red with a crossed-out speaker while sound is off. It's the same setting as **Mute** on the pause screen, and it's remembered.
- **Paused:** **Resume** and **Mute**. The game also pauses by itself when the tab is hidden or the window loses focus, and it always waits for you to resume.
- **Run over:** your final score, personal best and the wave you reached, the ship picker (for the next run), **Play again** and the **global leaderboard** (see 2.18).

### Tips

- **Drift:** your ship keeps drifting after you release thrust. Plan your turns early.
- **Streaks:** chain your hits. Destroying rocks within two seconds of each other raises the multiplier up to ×3.
- **Diamonds:** these pale blue rocks are rare, but every wave has at least one. They take two shots but are worth 50% more. Shots glance off their faces, so a well-angled shot can chip a diamond and still hit a second target.
- **Uranium:** hitting a green rock leaves a radioactive cloud for 2 seconds that wrecks whatever drifts into it, you included. Shoot uranium that sits among other rocks, and keep clear of the cloud.
- **Buoys:** if you can't reach a buoy in time, shoot it from a distance. A buoy is most valuable when it's surrounded by rocks.
- **Rapid fire:** 10 seconds goes fast, and it ends with the wave. Grab it when there are plenty of rocks left, and sweep the stream across clusters.
- **Death ray:** line up first. It charges for three quarters of a second, during which you can still turn to aim, then locks your heading while it fires. A line of rocks, or an alien behind a rock, is the best use of it.
- **Homing missiles:** launch one the moment an alien appears. It goes for the alien first and flies over any rocks in the way. With no alien, it takes out the biggest rock nearby, so it's a quick way to break up a crowded screen.
- **Nukes:** save them for a crowded screen. A nuke hits every rock on screen once, and clears every mine.
- **Saboteur mines:** listen for the soft beep once a second: it means mines are out. Shoot them from a distance, because once one wakes it's faster than you. A shield or a halo diamond will save you from one.
- **Repair meter:** kills during a streak fill it up to three times faster, and diamonds and aliens fill it fastest. Play carefully when it's nearly full: a crash drains half of it.
- **Kinetic halo:** its diamonds sweep round you once every 2 seconds. Drift close to a rock to let a diamond smash it, but don't count on it as armour, because rocks can slip between the diamonds.
- **Power-ups carry over:** clear a wave and you keep everything you're holding, so a shield or halo saved for later is worth having. Losing your ship is what costs you the halo, missiles, death ray and rapid fire.

---

## 2. Game rules

### 2.1 Arena and flight

- **The arena:** a fixed 960 × 720 logical space, scaled to fit the page.
- **Wraparound:** the ship, rocks, shots and buoys wrap around both axes and keep their velocity. Objects straddling an edge are drawn on both sides, and collisions are detected across the edges too.
- **Flight:** the ship rotates, thrusts in the direction it faces and keeps its momentum, with light drag and a top speed.

### 2.2 Shooting

- **One shot per press:** each press of Fire shoots once. Holding it down doesn't keep firing, unless rapid fire is active (see 2.13).
- **Fire rate:** at most **6 shots per second**, however fast you press. A press during the cooldown isn't lost: it fires as soon as the gun is ready.
- **Shot lifetime:** each shot lasts **1 second** and carries the ship's velocity.
- **One target per shot:** a shot hits **one target only**, whether that's a rock, the alien or a buoy.

### 2.3 Rocks: sizes and scoring

A large rock splits into two medium rocks, a medium splits into two small rocks, and a small rock disappears.

| Size | Base points | Diamond points (×1.5) |
|---|---|---|
| Large | 30 | 45 |
| Medium | 75 | 113 |
| Small | 150 | 225 |

- **One award per rock:** each destruction is scored once.
- **Rounding:** diamond values are rounded to whole points before the streak multiplier applies.

### 2.4 Rock materials

Each large rock gets a material when its wave spawns. Its fragments inherit that material.

| Material | Drawn chance | Shots to break | Points | Look |
|---|---|---|---|---|
| Stone | ≈ 23% | 1 | base | Charcoal with amber seams |
| Iron | ≈ 23% | 1 | base | Dark polished meteoritic iron with thumbprint dimples and rust spots |
| Copper | ≈ 23% | 1 | base | Bright salmon native copper, granular, with malachite-green patches |
| Uranium | ≈ 11.5% | 1 | base | Dark ore glowing green from inside, with a soft green halo |
| Obsidian | ≈ 11.5% | 1 | base | Black glass split by flickering violet lightning cracks |
| Diamond | ≈ 8% (rarest) | 2 (every size) | base × 1.5 | Aquamarine crystal, white seams and a glint |

- **Uranium** leaves a radioactive cloud when hit (see below). **Obsidian** plays exactly like stone for now. Every setting a type can have is listed in 4.11.
- **At least one diamond per wave:** if the draw gives a wave no diamond, one of its large rocks, chosen at random, becomes a diamond instead. So every wave has a shield to win (see 2.12).
  - Counting the guaranteed one, about 14% of large rocks in waves 1 to 10 are diamonds (more in the small early waves). Diamond is still the rarest.

- **The first hit on a diamond chips it:** you see a flash, sparks and fracture lines, and hear a "tink". A tough rock of another material (if one is tuned to need more hits) chips with a quiet version of its own impact sound.
  - A chip scores nothing, doesn't split the rock and doesn't affect the streak.
  - The second hit breaks the rock and scores it.
- **Crashing into a diamond:** if your ship crashes into one, it breaks immediately, whatever its damage.
- **Shots ricochet off diamonds:** a shot that hits a diamond rock still hits it exactly as before (chips it, or breaks and scores it). Instead of stopping, the shot glances off the face it struck, at the mirror angle to its approach, like light off a mirror.
  - **Range:** the shot keeps its speed and its remaining lifetime, so it flies only the distance left of its normal range.
  - **Damage:** whatever the ricochet hits next (a rock, a buoy or an alien) is hit exactly as by a direct shot: same damage, points, streak and repair meter. It can ricochet again off another diamond.
  - **Your ship is safe:** a ricochet never harms your own ship, just as your shots never do.
  - **The face is the one you see:** the bounce uses the crystal's drawn outline (`Sim.crystalOutline()`, shared with `rocks.js`), traced along the shot's path relative to the rock. The hit itself is still decided by the usual collision circle, so diamonds are hit exactly as before.
  - **One impact counts once:** after a bounce, the shot ignores that rock, and the fragments it breaks into, until it has flown clear of them.
  - A thin metallic whine and a fan of sparks along the new heading mark each ricochet; the whine rises a little with each further bounce of the same shot.
- **Uranium leaves a radioactive cloud:** every hit on a uranium rock (shot, ricochet, halo diamond, missile, blast, nuke or another cloud) leaves a small green cloud at the point of impact. It stays in place for **2 seconds** and has a touch radius of **30**.
  - **What it hurts:** everything that touches it takes **one hit**, once per cloud, exactly like a shot:
    - other rocks: they split, break or are chipped, and are scored with the streak and the repair meter as if you shot them;
    - your ship: it costs a life, or your electric shield. While you're invulnerable (after a respawn or a shield pop) it waits, and hits you if you're still inside once that ends;
    - the alien: shot down, with its points;
    - buoys: set off.
  - **What it doesn't hurt:** diamond rocks and their shards are unaffected. The uranium rock it came from and that rock's fragments are spared too, so one shot doesn't wipe out a whole uranium rock.
  - **Chain reactions:** another uranium rock in the cloud is hit, so it leaves its own cloud.
  - **Sound:** each contact, even with a diamond it can't harm, makes a corrosive "shhhh" like acid eating metal: sinking hiss and fizzing pops, at most one every 0.12 s.
  - **Not a crash:** flying your ship into a uranium rock costs the life as usual but leaves no cloud. Respawns avoid clouds.

### 2.5 Streak multiplier

- **Building a streak:** the first destruction scores ×1. Each further destruction within **2 seconds** of the previous one raises the multiplier by 1, up to **×3**. The higher multiplier applies to the hit that raised it.
- **Losing it:** the streak resets to ×1 when the 2-second window runs out, when you lose a life or when a new wave starts.
- **What counts:** destructions by shots, buoy blasts and nukes all count toward the streak. The alien bonus doesn't (see 2.8).

### 2.6 Waves

- **Size:** wave 1 has **4 large rocks**. Each later wave adds one more, up to **9**.
- **Diamond guarantee:** every wave has at least **one diamond** among its large rocks (see 2.4).
- **Speed:** rocks drift faster each wave, by **+7%** per wave, up to **1.6×** the base speed.
- **Safe spawning:** new rocks spawn away from the ship (and away from the respawn point if the ship is down), so you have time to react.
- **Between waves:** when the last fragment is gone, a "Wave N clear" banner and chime play, and the next wave starts **2 seconds** later.
- **Power-ups carry over:** completing a wave keeps everything you have: the electric shield and kinetic halo (see 2.12), rapid fire (see 2.13), unlaunched homing missiles (see 2.14), death ray shots (see 2.15) and nukes. Each is still used up in the normal way: the shield by a hit, halo diamonds by rocks, missiles, death rays and nukes when used, and rapid fire by its timer, which keeps running between waves. Shield pickups you haven't collected and buoys already on screen stay too, buoys along with their timers.

### 2.7 Lives and respawn

- **Lives:** you start with **3 lives** and can hold up to **5**.
- **Collisions:** hitting a rock costs a life, as does being rammed by the alien or being caught in a buoy blast, unless an electric shield absorbs the hit (see 2.12).
  - A rock you crash into still breaks, but scores nothing.
- **Respawn:** about 1.2 seconds after a crash, the ship respawns at a safe point. The centre is tried first, then a grid of points ordered by distance from the centre.
  - **What counts as safe:** no rock, alien or active blast nearby.
  - **If nothing is clear:** the game shows *"Holding position — waiting for a clear lane to respawn"* and keeps checking.
- **After respawning:** momentum is reset and you get **1.5 seconds of invulnerability**, shown by a cyan shield ring that drains.
- **Repair meter:** the green bar under Lives. Every rock or alien you destroy fills it, and when it's full you gain **an extra life**.
  - **Filling:** a small rock adds 1, a medium 2 and a large 3, multiplied by the streak at the moment of the kill. Diamonds add 1.5× that. Shooting down an alien adds 25.
  - **Only scored kills count:** a rock you crash into, or an alien that rams you, adds nothing.
  - **Size:** the first extra life takes **200**. Each life earned makes the next meter 25% longer (250, then 313, 391 and so on). Anything over the top carries into the next meter.
  - **Crashing:** losing a life also drains **half** of the meter. A hit absorbed by a shield drains nothing.
  - **At 5 lives:** a full meter gives **+2,000** points instead (not multiplied by the streak), and the next meter keeps the same size.
  - **Feedback:** an "EXTRA LIFE" popup with a rising fanfare, and the meter and lives glow green. A crash flashes the meter red as it drains.
- **Game over:** the run ends shortly after your last ship is lost. **Play again** starts a new run and keeps your personal best.

### 2.8 Alien ships (from wave 2)

- **When they appear:** from wave 2, an alien ship flies through the arena at random intervals.
  - The first one comes 6–14 seconds into a wave, then again 12–24 seconds after the previous one leaves or is destroyed.
  - Only one is on screen at a time.
  - None appear while your ship is down or between waves.
- **Five types:** each appearance is one of five ships, picked at random with equal odds. The **Hunter**, the **Scavenger** and the **Saboteur** have their own behaviour (below). The other two behave the same and differ only in look:

  | Type | Look |
  |---|---|
  | **Architect** | a cluster of dark drum modules with broken cyan rings and ember lights, slowly turning |
  | **Hunter** | a black dagger hull with pincer blades, serrated swept wings, red slit eyes and twin exhausts; it always turns to face you |
  | **Saboteur** | an orange four-armed cross round a domed hub with red marks and green eyes, slowly spinning |
  | **Scavenger** | a saucer with a glass dome, a green pilot, turning greenish-yellow portholes and two claw arms; dark red while it carries a stolen buoy |
  | **Specter** | a glowing violet dart with a forked tail that wavers like a mirage |

  Its debris, engine trail and far dot in the cockpit take the ship's colours, and the announcement names the type ("Alien Hunter incoming.").
- **Movement (all but the Hunter, and a Scavenger with a buoy to steal):** it enters from a random edge, away from your ship, and weaves across the arena on a curved path.
  - It flies at half the speed of the smallest rock fragments (including the per-wave speed increase), so a typical crossing takes about 16 seconds.
  - It doesn't wrap: once it leaves the arena, it's gone.
- **Shooting it:** a single shot destroys it for a flat **+1,000** points. The streak doesn't multiply this bonus, and it doesn't extend the streak.
- **Being rammed:** you lose a life and the alien is destroyed without points.
- **Buoy drop:** however it's destroyed, the alien leaves a **buoy** where it was.

#### The Saboteur

The Saboteur flies across like the others, but it leaves **proximity mines** behind.

- **Planting:** on its pass it drops **5 mines** along its path, one every 120 units it travels, and only where it's at least 60 units inside the arena. Each drop makes a dull clunk, and the first is announced. The mines stay after the Saboteur has gone, whether it flew off or was shot down, and they carry over to later waves. They don't hold up the end of a wave.
- **Look:** a spider-like mine: six angular, dark mauve claw plates with glowing red seams round a domed hub, in a soft red haze, with a lamp at its heart.
- **Asleep:** a mine sits still, its claws turning slowly, its lamp **blinking yellow** with a **soft beep once a second**. All mines blink and beep together, so you hear one beep a second however many there are. On each blink a faint dashed circle shows how close you can get. A new mine needs 1 second before it can wake.
- **Waking:** fly within **100 units** and it wakes with a rising electric whine: its lamp turns **red** and blinks fast, its claw plates spin up, and the beeps get **louder and faster**. A flickering thread of lightning reaches out to your ship as it locks on. A third of a second later its magnet switches on: the lightning turns into a bright, forked double arc and the mine **pulls itself at your ship**, faster than your ship can fly (up to 520 u/s), over the edges if that's shorter.
- **The explosion:** a mine that reaches your ship goes off in a full explosion: a white flash, a shock ring racing out, a fireball that cools to smoke, hull plates and burning embers thrown out, a hard crack and a deep boom, and the screen shakes. A mine destroyed at a distance goes off the same way, much smaller, with a sharp pop.
- **When it reaches you:**
  - **Electric shield:** the blast is absorbed. You're unharmed, but the shield is gone.
  - **Kinetic halo:** a halo diamond that touches the mine destroys it and is used up. You're unharmed. The diamonds orbit, so a mine can slip between them.
  - **No protection:** your ship is destroyed.
  - In the moments after a respawn (while you flash), a mine that touches you goes off harmlessly.
- **Destroying mines:** shots (yours, ricochets and the Talon's sentinels), the death ray, a nuke and buoy blasts all destroy mines. They score nothing. **Rocks pass over mines** without harming them.
- **Getting away:** shoot a mine before you get close, or as it comes at you. If your ship is lost to something else, a pulling mine coasts to a stop and falls asleep again.
- **Respawning:** your ship never respawns within reach of a mine.
- **Too many:** at most 12 mines can be in the arena. Past that, the oldest sleeping one fizzles out.
- **Points, ramming and the buoy:** the same as every other alien: +1,000 for shooting the Saboteur down, and it drops a buoy.

#### The Scavenger

The Scavenger steals loot: buoys, and the electric shield and kinetic halo pickups that large diamonds drop. Below, "loot" means either.

- **Going for loot:** if any loot is in the arena, including some left over from an earlier wave, it enters from a random edge like the other aliens and flies straight to it at 140 u/s. It picks the closest loot it can reach and beam in **in time**: before a buoy's timer runs out (shield and halo pickups have no timer) and before its own time in the arena is up (50 s). With nothing it can reach in time, it flies across like the others, and still goes for loot that turns up within reach on the way.
- **Changing targets:** on the way it keeps checking that it can still make it in time. If it can't, or the loot is gone (picked up, shot, a buoy's timer ran out, or it was snatched from the beam), it gives up on that loot for good and goes for the closest other loot it can reach in time.
- **Giving up:** if none is left, it turns for the nearest edge at 150 u/s and leaves empty-handed, announced as withdrawing. Loot that comes within reach while it's leaving turns it back.
- **Tractor beam:** from **68 units** (twice its size), it stops and hovers. A beam of greenish-yellow light reaches out, wraps the loot in a pulsing glow and reels it in at 70 u/s, with a warbling, rising hum. A buoy's timer keeps running while it's pulled.
  - **Snatch it back:** fly into the loot while it's being pulled and it's yours, as usual. Shooting a buoy sets it off as usual too, and its blast reaches the Scavenger.
- **Stolen:** when the loot is 18 units away, it's taken aboard with a sucking blip and a mocking two-note. "STOLEN" pops up, and over 0.4 s the hull turns **dark red** and the claws close. A buoy's timer stops while it's aboard.
- **Running away:** it then flies straight away from your ship at 150 u/s and leaves the arena with the loot, which is lost.
- **Shooting it down with loot aboard:** it drops **two things** side by side: what it stole and the usual random buoy. A stolen buoy keeps the time it had left, but at least 8 seconds. A stolen shield or halo comes back as the same pickup, with no timer. Shot down empty, it drops just the usual buoy. Ramming it drops them too, without the points.

#### The Hunter

The Hunter doesn't fly past: it hunts you.

- **Cockpit warning:** from the moment it appears until it's gone (left or destroyed), the cockpit view has a red frame that pulses slowly. On its right, a blinking red head-up-display block shows the Hunter's outline in corner brackets and the words **HUNTER DETECTED**. Under reduced motion, the frame and the block stay steady.
- **Warning:** when it appears you hear a two-tone radio alert, then a voice: *"Warning. Hunter inbound."* The voice is your browser's built-in speech, using a male English system voice (Daniel on a Mac), so it sounds a little different on each device. It follows the game's sound: nothing is spoken while the game is muted or paused.

- **Sneaking up:** it works its way round to a point behind your tail, out of your line of sight.
  - It weaves rather than flying straight.
  - It hops between medium and large rocks that hide it from your nose.
- **Being looked at:** if you turn your nose towards it (within about 24° either side) with no rock in between, it breaks off and runs for the nearest rock to hide behind. With no rock nearby, it dodges sideways out of your sight. It stays hidden for half a second before it starts stalking again.
- **Edges:** once in the arena, it wraps around the edges like your ship and the rocks, so it can't be cornered: run at it near an edge and it slips over the edge and comes back in on the far side. Only when it's leaving does it fly out for good.
- **Firing:** when it's within **400 units** of you, has a clear line of fire, and you aren't looking at it:
  1. **Charge:** its pincers glow and a plasma orb swells between them for about a third of a second, with a rising whine.
  2. **Shot:** it fires a red **bolt**. The bolt doesn't aim where you are. It aims where your drift will carry you, so **if you do nothing, it hits you**.
  - A clear line of fire means no rock between it and you, or between it and where you're drifting. It never fires in its first 1.2 seconds after appearing, and waits at least 1.6 seconds between bolts.
- **Defending against a bolt:**
  - **Electric shield:** absorbs it, like any other hit.
  - **Kinetic halo:** a diamond that touches the bolt destroys it and is used up. The diamonds orbit, so a bolt can slip between them.
  - **Homing missiles:** a bolt in flight is a missile's first target, even ahead of the alien. A missile launched as the bolt leaves intercepts it.
  - **Rocks:** a rock in its way stops the bolt. The rock isn't harmed.
  - **Dodging:** thrust or turn away, and the bolt misses and fizzles out after 3 seconds.
  - Your own shots pass through bolts.
- **Leaving:** it withdraws by the nearest edge (announced) when any of these happens:
  - it has fired **two bolts** and neither cost you a life (a bolt the shield absorbs counts as a miss);
  - a bolt costs you a life;
  - your ship is lost to anything else;
  - 45 seconds have passed.
- **Points, ramming and the buoy:** the same as every other alien: +1,000 for shooting it down, and it drops a buoy.

### 2.9 Buoys

- **Timer:** a buoy stays where it was dropped, with a **20-second** countdown shown above it and as a draining ring.
  - In the last 5 seconds both turn red and it beeps once a second.
  - A faint dashed circle shows how far its blast will reach.
- **Four kinds:** each buoy holds a **nuke**, **rapid fire**, **homing missiles** or a **death ray**, chosen at random with equal odds when the alien is destroyed. You can tell them apart by colour:
  - **Nuke buoy:** lime beacon, countdown ring and a trefoil emblem.
  - **Rapid-fire buoy:** magenta beacon, countdown ring and double-chevron emblem.
  - **Missile buoy:** an open olive ammo crate with two missiles standing in it, an orange countdown ring and an orange lamp on the lid.
  - **Death ray buoy:** electric-blue beacon, countdown ring and a lightning-bolt emblem.
  - Timer, explosion and blast rules are the same for all four.
- **Pick it up:** fly into it before the timer runs out to collect what it holds: **one nuke** (see 2.11), **rapid fire** (see 2.13), **two homing missiles** (see 2.14) or **one death ray shot** (see 2.15). Invulnerable ships can collect buoys too.
- **Pickup points:** collecting a buoy before its timer runs out also scores a flat **+2,000** (not multiplied by the streak), whatever it holds and even if it adds nothing. A buoy that explodes scores nothing.
- **It explodes** if:
  - the timer reaches zero,
  - a shot hits it (whatever time is left), or
  - another buoy's blast reaches it, which can set off a chain.
- **Buoys last:** they stay through wave changes and lost lives.

### 2.10 Blast (shockwave)

- **Size:** a round shockwave grows from the buoy over 0.4 seconds to a radius of **92**, the diameter of a large rock.
- **Rocks caught in it:** they're hit exactly as if shot. That means they're scored with the streak, split, and diamonds are only chipped.
  - Each rock is hit once per blast.
  - Only rocks that existed when it detonated can be hit, so the fragments it creates are safe from that blast.
- **Your ship:** you lose a life if you're inside it, unless you're invulnerable.
- **The alien:** an alien caught in it is destroyed for the usual +1,000 and drops its own buoy.
- **Other buoys:** they explode too.
- **What you see:** a fireball. While the shockwave grows, the fireball's white-hot body swells with it to the full hit radius. Then it cools through orange and red and fades as smoke over about a second. The cockpit view shows the same fireball.

### 2.11 Nuke

- **Firing it:** press `1` or tap **Nuke**. Your ship must be alive and you must have at least one nuke.
- **Effect:** every rock and fragment on screen takes **one shot-equivalent hit**, so:
  - large rocks become mediums, mediums become smalls and smalls disappear,
  - diamonds are chipped, or broken if already chipped,
  - points and streak apply as usual.
- **Not affected:** fragments the nuke creates aren't hit, and the nuke doesn't affect the alien or buoys.
- **What you see:**
  - a blinding flash;
  - a fireball at your ship that cools from white-hot to red smoke, with embers thrown out;
  - a ring of fire racing across the arena and slowing as it spreads, lighting up the rocks as it passes.

  The hits themselves land at once: the fire ring is only the visible blast front. In the cockpit view you're at ground zero, so you see a wall of flame receding towards the horizon all round you.
- **What you hear:** a distant, massive blast. A deep, muffled boom with a sub-bass drop (no sharp crack, as if heard from far away), then the sound rolls on for about four seconds as far-off echoes, each lower and fainter.
- **Carrying nukes:** they stack without a limit and last across lives. A new run starts with none.

### 2.12 Shields: electric shield and kinetic halo

- **Where they come from:** each large diamond drops one shield pickup when it breaks for the first time, however it breaks (shot, crash, blast or nuke).
  - It's an **electric shield** or a **kinetic halo**, 50/50.
  - The pickup drops where the rock was.
  - Chipping a diamond doesn't drop one, and neither do its diamond shards when they break. That makes one pickup per large diamond.
  - **Watch out for the Scavenger:** it steals pickups too (see 2.8). Shoot it down to get the pickup back.
  - Shots pass through shield pickups. They can only be collected.
- **Telling them apart:** the electric shield pickup is a blue crackling orb with a shield emblem. The halo pickup is a pale ring with three little diamonds circling it.
- **Combining them:** you can have both at once, and both work alongside rapid fire and nukes.
- **Pickup points:** these pickups have no timer, so collecting one scores a flat **+1,000** (not multiplied by the streak), even if it adds nothing.

#### Electric shield

- **Pick it up:** fly into it. Your ship becomes surrounded by crackling electric energy, a soft low energy hum plays, and the score bar shows **Shield ON**.
- **What it does:** the shield absorbs **one** hit from a rock, an alien ram, a Hunter's bolt or a buoy blast, then disappears with a loud *bzzzzt*.
  - Whatever hit you behaves as it would without a shield, but you keep your life: a rock still breaks with no points, and an alien is destroyed with no points and drops its buoy.
  - You get **0.75 seconds** of invulnerability straight after, so the fragments of the rock you just hit can't kill you on the next frame.
- **Picking up another while shielded:** you get only the usual **+1,000** pickup points. You still have only one shield.
- **End of the wave:** an equipped shield carries over to the next wave until it absorbs a hit. Shield pickups you didn't collect stay where they are, still collectable.
- **Respawn:** a respawned ship always starts without a shield.

#### Kinetic halo

- **Pick it up:** fly into it. **Three small diamonds** start orbiting your ship, evenly spaced on a close orbit (radius 36, just outside the electric shield), at **one revolution every 2 seconds**. A crystalline chime plays, and the score bar shows **Halo ◆◆◆**.
- **What it does:** when a diamond touches a rock, it delivers **one hit** to that rock, exactly like a shot, and shatters with a sharp crystal-breaking sound: a crack, a burst of glassy shards and a few fragments tinkling away.
  - The hit scores with the streak and fills the repair meter. It splits the rock, or only chips a diamond rock.
  - The other diamonds keep orbiting in their places, so a halo can hit up to three rocks in total. Each diamond hits one rock, and a rock is hit by at most one diamond at a time.
  - It hits rocks, and it destroys a Hunter's bolt (see 2.8). It ignores the alien, buoys and pickups.
- **It isn't armour:** the diamonds only hit what they touch. A rock that slips between them and reaches the hull still costs a life, or the electric shield if you have one.
- **Picking up another halo:** if diamonds are missing, the halo is restored to three. If it's already full, you get only the usual **+1,000** pickup points.
- **Ends when:** all three diamonds are used or your ship is lost. Completing a wave keeps it, with however many diamonds are left.

### 2.13 Rapid fire

- **Where it comes from:** a rapid-fire buoy, dropped by a destroyed alien (see 2.9).
- **Effect:** an alien device overclocks your gun for **10 seconds**. The gun becomes automatic: holding Fire shoots a continuous stream at **5× the normal cap**, 30 shots a second instead of at most 6.
  - When it ends while you're still holding Fire, the stream stops. Press again to shoot normally.
  - Shots work exactly as usual (same speed, range and damage) but glow magenta, and the ship's gun glows magenta while it lasts.
  - The score bar shows the seconds left under **Rapid**. An overclock whine plays on pickup and a power-down when it ends.
- **Picking up another while active:** the timer restarts at 10 seconds. It doesn't stack beyond that.
- **Works alongside everything else:** you can have rapid fire, a shield and any number of nukes at the same time. A shield absorbing a hit doesn't end it.
- **End of the wave:** rapid fire carries over to the next wave. Its timer doesn't pause, so the 2 seconds between waves count.
- **Losing your ship:** rapid fire ends, and a respawned ship starts without it.

### 2.14 Homing missiles

- **Where they come from:** a missile buoy, dropped by a destroyed alien (see 2.9).
- **Pick it up:** **two missiles** are armed and shown on the left and right sides of your ship. A double clunk plays.
  - **Holding one:** the pickup refills you to two.
  - **Holding two:** nothing changes, and you get only the usual **+2,000** buoy pickup points.
- **Launching:** press `2` or tap **Missile**. Each press launches one missile, left side first, then the right one. Your ship must be alive.
  1. **Air push:** the missile is pushed sideways with a hiss, out to **two ship lengths** (76 units) from the hull. It keeps your ship's drift while it's pushed.
  2. **Lock-on:** it picks a target, and a red crosshair appears on it with a lock beep.
     - **A Hunter's bolt in flight comes first** (the nearest, if there were ever more than one): the missile intercepts it.
     - **Then the alien**, whenever it's on screen.
     - Otherwise it picks the **largest rock** on screen, and the **closest** one if several are the largest size.
  3. **Boost:** the engine ignites with a rocket roar, and the missile accelerates to high speed and homes in, leaving flame and smoke.
- **Hit:** an explosion, and the target takes **one hit**, exactly like a shot.
  - A rock splits, or a diamond is only chipped. Points, streak and the repair meter apply as usual.
  - The alien is destroyed for the usual +1,000 and drops its buoy.
  - A bolt is destroyed.
- **Only the target:** a missile flies over everything else, so a rock in the way never takes a missile meant for the alien.
- **Changing target in flight:**
  - If the alien leaves the screen, the missile turns to a rock, chosen as above.
  - If its rock is destroyed first, the missile picks a new one.
  - If an alien appears, the missile switches to it. If a Hunter fires, the missile switches to the bolt.
- **Nothing to hit:** a missile with no target fizzles out after **5 seconds**.
- **Losing your ship:** missiles still on your ship are lost. Missiles already flying keep going. Completing a wave keeps them.
- **Works alongside everything else:** shields, rapid fire and nukes.

### 2.15 Death Ray

- **Where it comes from:** a death ray buoy, dropped by a destroyed alien (see 2.9).
- **Pick it up:** each buoy gives **one shot**, and your ship holds up to **two**. With two already aboard, a buoy just scores its 2,000 points. A clunk plays and "DEATH RAY" pops up.
- **Firing:** press `3` or tap **Ray**. Your ship must be alive, and a ray already charging or firing must finish first.
  1. **Charge (0.75 seconds):** a buzzing sphere of blue electricity swells round your ship, crackling, with arcs striking the hull. You can still turn to aim. For its last fifth it collapses into the centre of the ship with an inward rush.
  2. **Beam (0.8 seconds):** a bright electric beam fires straight from the nose, with a blue flash over the arena, a hard crack and a deep, menacing drone. **Your ship can't turn while it fires**, so the beam holds its line. You can still thrust and shoot, and the beam moves with you.
- **Reach:** the beam runs from the nose to the edge of the arena. It **doesn't wrap**, so nothing behind you or past the edge is touched.
- **What it destroys:** everything it touches while it fires, including things that drift into it:
  - **Rocks** take the equivalent of **two hits**. A large rock ends up as small fragments; medium and small rocks are gone. A diamond (which takes two hits) breaks into its fragments. Each hit scores and builds the streak as a shot would, and a uranium rock still leaves its cloud.
  - **The alien:** shot down for its usual points, and it drops its buoy as usual.
  - **Buoys:** destroyed without going off (no blast).
  - **Shield and halo pickups:** destroyed.
  - **Hunter bolts:** burned away.
  - **Spared:** each rock is hit by one firing only once, together with the fragments it breaks into, and anything that firing makes (fragments, the alien's buoy, a diamond's pickup) is left alone.
- **Losing your ship:** death ray shots on your ship are lost, and a charge or beam in progress stops. Completing a wave keeps them.
- **Cockpit view:** while charging, blue electricity crackles in from the edges of the view and draws in to the centre; while firing, the beam runs straight ahead to the vanishing point and the view glows blue.
- **Reduced motion:** the arcs hold still, the beam doesn't flicker, and the arena flash is much fainter.

### 2.16 Ship powers

Each ship design has its own super power. It charges while you play, and once it's full you set it off with `Q`. The **Talon** has **Sentinels**, the **Wraith** has **Chrono Drive**, the **Mantis** has **Gravity Crush** and the **Corsair** has **Phantom Shift**.

- **The meter:** in the score bar, the first word of the power's name over its charge and a cyan bar. In the cockpit view, the same bar sits bottom centre in ten segments with the full name.
- **Start:** each run starts with the meter **half full (50%)**.
- **Passive charge:** while your ship flies, it gains **0.5% a second** (the Corsair **1% a second**). On its own that fills the first charge in 100 seconds and every later one in 200 seconds (the Corsair: 50 and 100).
- **Energy shards (every ship):** a rock you destroy for points may leave an **energy shard**: 35% of large rocks, 25% of medium ones and 15% of small ones. It's a small spinning mint crystal that drifts off slowly, blinks once it's about to go, and fades after 7 seconds. Fly into it to collect it: **+3%** charge, with an "ENERGY +3%" popup in your power's colour. Shards score no points. (`power.shards.enabled` switches them off for every ship.)
- **Your ship's own ways to charge it:** each design charges faster by playing to its style (see each ship below).
- **Ready:** at 100% a glassy chime plays and a voice announces it ("Sentinels are ready.", "Chrono Drive ready.", "Gravity Crush is ready.", "Phantom Shift is ready."). The name in capitals ("SENTINELS READY" and so on) pops up over your ship, the meter reads **READY** and glows, and the button lights up.
- **Using it:** press `Q`, tap its button, or click the meter. Your ship must be alive. The meter **empties at once** and stays empty while the power works. It starts charging again once the effect is over.
- **Losing your ship:** the charge you've built up is kept. A power that's running ends at once, except the Talon's Sentinels, which carry on without you.
- **Waves:** the charge carries over, like everything else.

#### Talon: Sentinels

*Firepower · marksmanship.* The Talon sets down two stationary twin-barrelled combat sentinels that pick off whatever comes close to them.

- **Charging it** (on top of the passive 0.5%/s). Only your ship's own gun counts:

  | Action | Charge |
  |---|---|
  | Five gun shots in a row that hit something (a rock, the alien or a buoy) | +4% |
  | Destroying a rock 320 units or more from your ship (its edge) | +2% |
  | Shooting down the alien | +10% |

  - **The chain:** each shot counts once, for the first thing it hits (a shot that ricochets doesn't count twice). A shot that flies out its lifetime without hitting anything **resets the chain** to zero. A chip on a tough rock counts as a hit. **Rapid-fire shots don't count:** they neither add to the chain nor break it.
  - **Popups:** each reward shows in amber: "SHARPSHOOTER +4%" over your ship, "LONG SHOT +2%" or "ALIEN DOWN +10%" under the kill's points.
- **What it does:**
  - **Deployment:** the moment you press `Q`, two sentinels launch from your ship and land **64 units to either side of it**, across its heading. They take 0.45 s to land and unfold before the first round.
  - **Autonomous fire:** each sentinel turns its turret (7 rad/s) towards the **target closest to it**: a rock or the alien on screen whose edge is within **520 units**. It **leads** a moving target, so the round meets it where it's going, and fires once it's on aim. Rounds leave every 0.4 s, from its two barrels in turn.
  - **10 rounds each.** A sentinel doesn't waste rounds: a target that already has as many sentinel rounds flying at it as it takes to break (one for a plain rock, more for a tough one) is left alone, and they move on to the next closest. A target that a round can't reach within its lifetime is skipped too.
  - **Ordinary rounds:** they fly at shot speed (640 u/s) for a shot's lifetime, and **hit the first thing in their way**: another rock drifting across the line of fire takes the hit instead. Hits are scored like your own shots (points, streak, splitting, ricochets off diamond).
  - **Stationary:** the sentinels stay where they landed for **8 seconds**, or until both have fired all their rounds, whichever is first. Nothing can hit them. A sentinel that runs dry folds up and disappears.
  - **They carry on without you:** if your ship is lost, the sentinels keep firing until they're done.
  - Their kills don't add charge (nothing does while a power runs).
- **What you see:** two pods shoot out from the ship trailing amber streaks, tumbling as they go, and land with an amber ring pulsing out. Each one unfolds three landing claws round a hexagonal base, with a ring of ten amber pips showing its rounds left. On top sits a gunmetal turret head with an amber sensor eye and twin barrels that kick back in turn, each round with a muzzle flash and a cone of sparks. A dashed amber sight line runs from the barrels to its target, which is marked with rotating brackets. A thin amber arc round the base counts down the time left. The rounds are amber tracers, told apart from your own blue shots. When it's done, the barrels and claws fold in and it fades away. In the cockpit view the sentinels stand where they really are, turning their barrels, and their tracers fly amber.
- **What you hear:** a pneumatic thunk as each pod is ejected, a servo whir as it flies, a metal clamp and a low knock as it lands, the servos unfolding, then a two-note "online" chirp. Each round is a hard, dry "tchak", tighter and brighter than your own soft shot, panned to where it's fired. A sentinel that runs dry winds down with a falling servo whine.
- **Reduced motion:** the sight line and brackets hold still, and the eye doesn't pulse.

#### Corsair: Phantom Shift

*Dimensional stealth · scavenging.* The Corsair slips into a parallel dimension where time stands still, and its specter plants dimensional charges inside everything nearby.

- **Charging it** (on top of its passive 1%/s, twice the other ships'):

  | Action | Charge |
  |---|---|
  | Collecting a buoy (any kind) | +20% |
  | …with under 3 seconds left on its timer | +10% more |
  | Collecting an electric shield | +12% |
  | Collecting a kinetic halo | +12% |

  - Energy shards charge it too (+3%), as they do every ship's power (see above).
  - **Popups:** each reward shows in mint over your ship: "SALVAGE +20%" (and "LAST SECOND +10%" above it), "SHIELD +12%", "HALO +12%", "ENERGY +3%".
- **What it does, for 3 seconds:**
  - **Time stops** for everything but your ship: rocks, the alien and its bolts, your own shots and missiles, buoy timers, clouds, blasts, shards and debris all freeze where they are. The streak timer pauses too.
  - **Your ship is phased:** you keep flying and turning normally, but you pass through everything. Nothing can hit you, and you can't pick anything up. **Your weapons are off**: no gun, missiles, nuke or death ray. It can't be set off while the death ray charges or fires.
  - **The specter:** a copy of your ship sets out after 0.25 s and sweeps through up to **10 targets**: the nearest rocks and the alien on screen, wherever they are. It starts with the **nearest one**, then circles **clockwise** round your ship to the rest, flying spiral arcs between them at one steady speed, and is back with you 0.3 s before the end. Bolts, buoys and pickups are never targets.
  - **Marks:** passing through a target **marks** it instead of destroying it.
  - **Time returns:** **each marked target blows up from within**, all at once. Each takes **one hit**, scored as usual: a plain rock breaks, a diamond or a two-hit rock is chipped, the alien is shot down. Fragments from those hits take nothing more. Everything else carries on exactly where it froze. You get 0.6 s of invulnerability, in case you're inside a rock when it comes back.
  - Its own kills don't add charge.
- **What you see:** the colour drains from the arena in a circle spreading out from your ship behind a bright mint edge, into a cold mint monochrome under a dark vignette and faint rolling scanlines, with slices of the picture glitching sideways. Your ship turns see-through and flickers, split into a mint double either side. The specter streaks out as a bright mint copy of your ship, trailing a glowing ribbon and afterimages, and its route still to come shows as faint dots. Every target it passes gets a **sigil burning inside it**: a broken ring and a triangle turning opposite ways, and cracks of light from a glowing core that grows brighter as the end nears. When time returns: a pale flash and a ring racing out from your ship, the colour snaps back, and each marked target bursts from inside, a white-hot core with shafts of light, a mint shock ring and a violet afterglow, with sparks and a shake. In the cockpit view, the scene goes mint monochrome with scanlines under a mint frame, marked targets glow, the specter streaks by as a bright light, and the return flashes white.
- **What you hear:** a reversed rush of air sucked in, cut off by a hollow "whomp" and a sub drop. Then stopped time: a cold chord of slowly breathing, detuned sines, a glassy shimmer high above it, a thin wind and a slow, deep heartbeat. The aliens go silent. Each mark is an airy whoosh and a crystal "ting" that climbs the scale with each target. When time returns, the dimension is sucked shut, a snap, then a heavy layered boom from every marked target a few milliseconds apart. A collected shard is a bright double blip.
- **Reduced motion:** no glitching slices or rolling scanlines, the sigils and shards hold still, fewer light shafts, and a much fainter flash.

#### Wraith: Chrono Drive

*Time manipulation · high-speed precision.* The Wraith speeds up its own perception of time, so everything around it seems to move in slow motion.

- **Charging it** (on top of the passive 0.5%/s):

  | Action | Charge |
  |---|---|
  | Flying above 65% of top speed | +0.5% a second |
  | High-speed near miss: a rock, the alien or a bolt passes within 36 units of your hull while you fly at 60% of top speed or faster | +6% |
  | Extremely close near miss: the same within 8 units | +12% (instead of 6%) |
  | Flying between two rocks: you pass through the gap between two rocks that are close to you and at most 80 units apart (each pair counts once every 2 seconds) | +10% |
  | Destroying a rock while at top speed (92% or more) | +3% |

  - **A near miss is scored when it's over:** once the gap opens again with your ship in one piece. Each pass counts once. Nothing counts while you're invulnerable after a respawn, and a rock you shoot point-blank isn't a near miss.
  - **Popups:** each reward shows over your ship in cyan: "NEAR MISS +6%", "CLOSE CALL +12%", "THREADED +10%", or "TOP SPEED +3%" under a kill's points.
- **What it does, for 10 seconds:**
  - Rocks (and their spin), the alien and its bolts move at **25% of normal speed**. The alien's timers run slow too.
  - **Your ship keeps its normal speed and turning.** Your shots, missiles and death ray also keep normal speed, and your fire rate doesn't change.
  - **Collisions are still lethal.**
  - Debris from explosions drifts slowly too, but your exhaust doesn't. The proximity alert and the cockpit's gunsight allow for the slower world.
- **What you see:** it starts with a **black hole swallowing everything**. Over about two thirds of a second, a black event horizon opens round your ship inside a hot, swirling accretion disc. Specks of matter spiral in from all over the arena, darkness closes in from the edges, and the star streaks bend inwards. The whole arena shrinks and twists towards your ship. Then the horizon collapses into the ship with a violet flash and a shake (the gulp). The world snaps back with a small rebound, and a violet ring races out. In the cockpit view, the black hole is dead ahead, seen edge-on: a flattened glowing ring round a black disc that tightens, then a violet flash. The arena loses its colour under a cold vignette, while your ship, shots and missiles keep theirs. The stars stretch into thin lines streaming back from your motion, and the Wraith leaves a trail of translucent cyan afterimages. For the last 0.8 seconds a **wormhole** builds: the edges darken into a tunnel, rings of cyan and violet spiral in round the ship, faster and faster, and the star streaks bend to point at it. Then you **emerge back into reality**: a white flash, and the world bursts out from the ship and settles back to its size. Light rays shoot outward, shock rings split into red, green and blue like a lens, the stars are flung away from the ship before shrinking back to points, and sparks scatter. The cockpit view narrows to a bright point ahead, then flashes white. In the cockpit view the scene goes grey under a cyan frame that breathes slowly, and the gauge counts down the seconds.
- **What you hear:** a suction swirl rises and spins round you, cut off by a deep implosion "gulp". Then time drops away with a long, deep whoosh sinking into the low end. Then the world goes deep, muffled and smeared: everything passes through a low-pass filter, soft distortion and a short echo. A low drone breathes underneath, and a slow wooden clock ticks twice a second. The aliens go silent: no alien hum, no tractor beam, no Hunter alarm or warning, and no bolt sounds. Shooting one down still makes its explosion. As the wormhole builds, it pulls you through with a rising rush. When you come out, the sonic boom lands, with two dull cracks a tenth of a second apart over a heavy low body. A bright chord shimmers out, and a deep whoosh rushes away.
- **Reduced motion:** the star streaks are shorter, and the screen-wide effects don't flicker.

#### Mantis: Gravity Crush

*Gravity · close-quarters brawling.* The Mantis opens its core, drags everything nearby onto a ring round its hull, and blasts it all apart.

- **Charging it** (on top of the passive 0.5%/s). Distances are from the centre of your ship to the edge of the rock:

  | Action | Charge |
  |---|---|
  | Destroying a rock within 100 units | +3% |
  | Destroying a rock within 50 units | +6% (instead of 3%) |
  | Your electric shield absorbs a hit (a rock, the alien, a bolt, a blast or a cloud) | +15% |
  | Your kinetic halo destroys a rock | +5% (instead of the distance reward) |
  | Surrounded: 4 or more rocks within 150 units | +1% a second |

  - Only a hit that **destroys** a rock counts: chipping a tough one doesn't, and ramming one doesn't either.
  - **Popups:** each reward shows in magenta: "CLOSE KILL +3%" or "POINT BLANK +6%" or "HALO KILL +5%" under the kill's points, and "SHIELD SOAK +15%" over your ship.
- **What it does:**
  - **The pull:** the moment you press `Q`, up to **10 targets** are caught: the nearest rocks and the alien whose edge is within **200 units** of your ship. Over 0.7 s each is dragged onto a ring just outside your hull (its edge 10 units clear of it). Then the targets circle there and travel with you. Anything that enters the reach later in that second (a rock flying in, a fragment breaking off) is caught and pulled in too, faster, so it reaches the ring before the wave, with a lightning strike lashing out to it. At most 10 are held at once; a target destroyed during the pull frees its place. Held targets can't touch your hull, and the proximity alert ignores them.
  - **The shockwave:** **one second** after you pressed `Q`, it goes off. Each caught target takes **one hit**, like a shot, scored as usual. A plain rock breaks, a diamond is chipped and an alien is shot down. The survivors and all the fragments are **flung outwards at 380 units a second** and slow back to their own speed over a couple of seconds. Each target is hit only once, and nothing else in the arena is touched.
  - **No general immunity:** anything that wasn't caught is as lethal as ever, including a flung fragment that comes back round. A uranium target hit by the shockwave leaves **no radioactive cloud**. Its own kills don't add charge.
  - **Losing your ship** while it compresses lets the targets go on their old courses, with no shockwave.
- **What you see:** the hatch of armour plates over the Mantis's **magenta core** slides open and the core swells, pulsing faster and faster. A **gravity sphere** pops out from the core to the full reach: a violet bubble with a glowing magenta rim, like a lit soap film, and a lattice of meridians round a tilted, spinning globe that gives it depth and spins faster as it compresses. Inside, a dark well, lensing rings rippling inwards ever faster, and streaks of matter spiralling down into the core. Sparks crawl over the surface, and a dashed ring marks the live reach. **Purple lightning** forks from the core to every target, re-struck many times a second, and lashes out to anything caught late. The whole view pinches in towards your ship and throbs. In the last 0.14 s the sphere **implodes** onto the ship and the core flares white. Then the **plasma blast**, drawn with the nuke's fire code in the power's own colours: a short white-violet flash over the arena; a turbulent ring of violet plasma with a white-hot edge and flame tongues racing out past the reach, with space buckling dark just behind it; a billowing fireball that cools from white through pink and magenta to an indigo haze; forked lightning bursting out from the core; sparks on every target, a shake and a punch of the view outwards. The core closes again over the next second. In the cockpit view, a violet well darkens the view and throbs under a magenta frame, with lightning crawling in from the edges. Then the shockwave flashes, and its front races across the horizon as a widening ring.
- **What you hear:** the core unlocks with a heavy clunk and a hiss. A deep throb pulses faster and faster and bends upwards as the field tightens, and a low suction rises under it. Over it, the lightning **crackles**: a constant dry rattle of sparks wandering round you, and sharp strikes, each a snap, a rattle and a fizzing electric buzz, in a burst as the bolts first lash out and then throughout (one more for each late catch). Then a **bass-heavy explosion**: a crack, a huge low thump, stacked sub drops and a deep whoosh rushing outwards, while the plasma fizzles out in a thinning spray of crackles.
- **Reduced motion:** no pinch or punch of the view, fewer rings and specks, no surface sparks, fewer blast rays, a steady core glow and a fainter flash.

### 2.17 Personal best and settings

- **Saved locally:** the personal best, the sound setting (Silent / Mute) and the title-music setting are saved in the browser's local storage.
- **Without local storage:** the game still works, but the values only last for the session.

### 2.18 Global leaderboard

- **Every run counts:** when a run ends, its score is sent to a global leaderboard shared by everyone who plays.
- **Your pilot name:** your first run gives you a random pilot name, such as *Cobalt Falcon 41*. It's tied to this browser, and you keep it unless you change it.
- **Changing your name:** on the Run over screen, choose **Edit name** next to your pilot name, type a new one and press **Save** or `Enter`. `Esc` or **Cancel** keeps the current name. A name can be up to 20 characters: letters in any language, digits and single spaces. Punctuation, symbols and emoji aren't allowed. Names are unique on the board, ignoring upper and lower case, so the game tells you if one is already taken. **Edit name** appears once your run has been recorded.
- **One entry per pilot:** the board keeps your **best** score. A lower run is still recorded but doesn't lower your entry. Equal scores rank by who reached them first.
- **On the title screen:** the top 10, under the controls panel beside the title (or under the game on smaller screens).
- **On the Run over screen:** your pilot name, best score and place, and the top 10 (top 5 on small screens), with your own row highlighted.
- **Top 100:** **View top 100**, on the title screen or the Run over screen, drops down a panel with the top 100: place, pilot, score and the date each score was set. Your row is highlighted, and the panel says your place, or that you're not in the top 100 yet. It's loaded fresh each time it opens. `Esc`, **Close** or a click outside closes it.
- **Offline or unavailable:** the game is never held up. The panel says the board is unavailable, and the score is sent with your next run instead.
- **Only played runs count:** pressing **Play** asks the board for a ticket for the run, and the score is sent with it when the run ends. A run that started while the board couldn't be reached can't be saved, and the panel says so. The board also refuses a score too high for how long the run lasted, or one that doesn't add up to what was destroyed and collected in the run.
- **What's sent:** a random player ID (kept in this browser and never shown), and your score. Nothing personal.

---

## 3. Architecture

### 3.1 Files

```
games/shard-drift/
├── index.html         Page: site header/nav, CSS, import map, mount call
├── sim.js             Simulation core: all rules and tuning; no DOM, canvas or audio
├── game.js            Entry module: mount, input, modes, events, loop, rendering
├── ships.js           Player ship designs: painters, engines, missile mounts, the missile painter, the Talon's sentinels
├── config.js          Shared constants: FX, COLORS, MATERIALS, SURFACES, storage keys
├── storage.js         localStorage wrapper with an in-memory fallback
├── audio.js           Every sound effect and the title music (Web Audio)
├── rocks.js           Rock outlines and procedural surface textures
├── aliens.js          Alien ship types' looks: painters, colours and names
├── template.js        The game's markup (score bar, arena, overlays, panels)
├── hud.js             Score bar and its action buttons
├── leaderboard-ui.js  Leaderboard panels: Run over board, title top 10, top 100
├── cockpit.js         Cockpit view: first-person projection of the arena under it
├── nuke.js            The nuke's explosion (timing, shape, fire colours for both views) and Gravity Crush's plasma blast
├── deathray.js        The death ray's charge sphere, beam and buoy emblem for both views
├── sky.js             The wave's backdrop body: twelve planets, stars and other objects
├── leaderboard.js     Global leaderboard client (Supabase REST via fetch)
├── markdown.js        Small Markdown renderer for the in-game Rules & guide panel
├── supabase/leaderboard.sql  Leaderboard backend: access rules, start_run(), submit_score() with its checks, and set_pilot_name()
├── about/index.html   About page: a marketing one-pager for players (not part of the game)
├── about/*.jpg        Its screenshots: mantis (hero), talon (rocks), cockpit, and power-<ship> for each fleet card
├── CREDITS.md   Asset provenance and attribution
└── README.md    This document (also loaded into the Rules & guide panel)
```

- **Modules:** the shell is split into native ES modules, loaded by the browser with no bundler. `index.html` has one entry, `import { mount } from '/games/shard-drift/game.js'`, and `game.js` imports the rest.
  - `sim.js`, `markdown.js` and `leaderboard.js` stay plain scripts with no `import`/`export`, so Node can still `require()` them. The modules import them for their side effect (they set `window.ShardDriftSim`, `window.ShardDriftMarkdown` and `window.ShardDriftLeaderboard`) and read them from there; `config.js` exports the simulation as `Sim`.
  - **Version stamps:** an **import map** in `index.html` maps every module to its URL with a shared `?v=` stamp. The modules import each other with plain relative paths (`./audio.js`), and the map turns those into the stamped URLs. That way a browser never pairs a fresh file with a cached old one.
- **Integration:** the page follows the site's conventions, with a self-contained HTML file, the nav markup duplicated inline, CSS inline and absolute asset paths. It's served by GitHub Pages as a directory index, so `/games/shard-drift/` resolves to `index.html`. Its head carries the search and sharing tags: description, canonical URL, Open Graph image (`about/mantis.jpg`) and a `VideoGame` JSON-LD block. Keep the description in step with the about page's when the game's pitch changes.
- **Rules panel:** the start screen's **Rules & guide** button opens a modal `<dialog>`. On first open it fetches `README.md` from next to the modules (`README_URL` in `config.js`) and renders it with `markdown.js`, which escapes all text and keeps only http(s), relative and `#` links. If the fetch fails, the panel shows a link to the file instead. GitHub Pages serves `README.md` as plain text, so no build step is involved: edit this file and the panel follows.
- **Leaderboard:** `leaderboard.js` talks to the project's Supabase REST API with `fetch`, using the publishable key, which is designed to be public. What that key can do is set on the server by `supabase/leaderboard.sql`:
  - **Reads:** anyone can read `display_name`, `score` and `updated_at` from `global_leaderboard`. `player_id` isn't readable; it's the secret that identifies a player's row.
  - **Run tickets:** `start_run(p_player_id)` (security definer), called by `startRun()` in `game.js` through `leaderboard-ui.js`, records the run's start time on the server in `leaderboard_runs` and returns a `run_id`. It allows 60 runs per player an hour and clears unused tickets after a day and finished runs after 90 days. Nobody can read or write `leaderboard_runs` directly.
  - **Writes:** nobody can write to the table directly. `submit_score(p_player_id, p_run_id, p_score, p_stats)` (security definer) checks the score (0 to 100,000,000) and the ticket: it must be that player's, unused and under 6 hours old (`invalid run`, `run expired`). It refuses a score over `run_cap(seconds since the start)` (`score not plausible`), which is 25,000 plus 2,000 a second, set well above what real runs earn. Then it checks the score against what it's made of (below). A run over the cap or failing a check spends its ticket, keeps the reason in `leaderboard_runs.refused` (`cap` or the check's name) and returns no row, so a ticket can't be used to probe the limits. Otherwise it marks the ticket used, inserts the player with a server-picked random name or keeps the higher of the two scores, and returns `pilot`, `best` and `place`.
  - **Consistency checks:** the sim counts what each run's score is made of in `run.stats`: scored rock destructions by size (diamonds apart), aliens shot down, buoys collected, shield and halo pickups, and repair bonuses. Those are the only five ways to score. `runStats()` in `leaderboard.js` sends them with the wave reached as `p_stats`, and `run_consistent()` in the SQL checks them:
    - the score minus the flat awards (1,000 an alien or pickup, 2,000 a buoy or repair bonus) lies between the rocks' base points (all at ×1) and three times that (all at ×3);
    - no more rocks than the waves reached held (4, 5, … up to 9 large a wave, each making 2 medium and 4 small), and at most one shield or halo per large rock;
    - at least 2 seconds per wave cleared, and at most one alien (and buoy) per 6 seconds from wave 2;
    - no more repair bonuses than the kills' repair units could fill (312 units each at 5 lives).
    The checks mirror the game's tuning, so **a change to points, waves, aliens, pickups, the streak or the repair meter in `sim.js` needs the same change in `run_consistent()`**. The checks were tried against 24 fifteen-minute bot runs of the sim (all four ships, an aim-bot that can't die): all pass, and the bot makes about 900 points a second.
  - **Offline:** a score refused for a network or server error is kept in the browser with its ticket and stats (`shardDrift.boardPending`, `{ run, score, stats }`, the higher of two) and sent before the next run's score. A score the server refused (used, expired or unknown ticket, over the cap or failing a check) is dropped, and the panel says so.
  - **Tuning the cap:** accepted runs keep their score and length in `leaderboard_runs`. The queries at the top of the "Run tickets" section in the SQL file list the fastest-scoring runs and the refused ones; tighten the two numbers in `run_cap()` once there's real data, and look at refused runs for a check that's too strict.
  - **Renames:** `set_pilot_name(p_player_id, p_name)` (security definer) changes only the caller's own row. It tidies the name with `clean_pilot_name()` and refuses it with `invalid name`, `name taken` or `unknown player`. `clean_pilot_name()` NFC-normalises the name, trims it, collapses runs of spaces and allows 1 to 20 characters. It refuses punctuation, symbols, emoji, control characters and other kinds of space. It lists the characters it refuses rather than the ones it allows, so the result doesn't depend on the database locale. `cleanName()` in `leaderboard.js` applies the same rule in the browser, using `\p{L}`, `\p{M}` and `\p{Nd}`. The SQL file ends with a self-test that stops with an error if the rule misbehaves.
  - **Moderation:** to change or remove a name, edit or delete its row in the Supabase table editor.
  - **Limits:** the tickets and checks stop a score being posted without playing, but not made-up figures that wait long enough, stay under the cap and add up, because the browser can't prove a score was earned. Stopping that would need server-side replay checks. To remove a bad entry, delete its row in the Supabase table editor.
  - **Setup:** run `supabase/leaderboard.sql` once in the Supabase SQL editor (it's safe to run again). Until then the game still runs; the panel just says the board is unavailable.
- **About page:** `about/index.html` describes the game for players in plain language, with no technical detail: the hero, the four ships and their powers, the rock types, all five alien ships, the loadout and the cockpit view. It follows the same site conventions as the game page (its own copy of the header, nav and analytics tag) and keeps Shard Drift as the active Utils item. Each fleet card shows the ship itself on a plate over the corner of its power shot, drawn live by `paintPlayerShip()` from `ships.js` (engines lit, missiles aboard, bobbing gently, still for reduced motion, drawn only while on screen). The alien section does the same with `paintAlienShip()` from `aliens.js`: a tile for each of the five types, the Hunter and the Scavenger with their behaviour, the other three with their look and a "Special ability: coming soon" tag (drop the tag, and describe the ability, when one gets its own behaviour). So the page has its own small **import map** for `sim.js`, `config.js`, `aliens.js` and `ships.js`: **bump its `?v=` stamp together with the game page's.** The hero, rocks and cockpit screenshots are full-arena captures at 1611×1208 (the cockpit strip at 1611×242). The `power-<ship>.jpg` shots are 1200×900 crops around the ship, about twice as close as the full arena, so the ship and its power both read clearly; retake them when a ship or power changes look. The game page links to it from its credits line, and it's listed in the site's `sitemap.xml`.
  - **Keep it current:** whenever a change here adds or changes something a player would notice (a ship, power, rock, alien, pickup or mode), update the about page in the same change as this README: its copy, the fleet list in its script, and a fresh screenshot if the look changed.
- **Nav link:** the "Shard Drift" link in the Utils dropdown appears in `index.html`, `tetris.html`, `notepad.html`, `music.html`, `pdf-editor.html`, this game's `index.html` and `about/index.html`.

### 3.2 Layers

```mermaid
flowchart LR
  subgraph Page["index.html"]
    Nav[Site header + nav]
    Mount["ShardDrift.mount(#shard-drift)"]
  end
  subgraph Shell["game.js + modules (browser only)"]
    Input[Input: keyboard, pointer]
    Loop[rAF loop]
    Events[Event handler]
    Render[Canvas renderer]
    Audio[Web Audio synth]
    UI[HUD + overlays + live region]
    Life[Lifecycle: visibility, pagehide, destroy]
  end
  subgraph Core["sim.js (pure)"]
    Tuning[TUNING]
    State[Run state]
    Step["step() / advance()"]
  end
  Mount --> Shell
  Input -- held flags --> Loop
  Loop -- "advance(run, held, dt)" --> Step
  Step --> State
  State -- "run.events" --> Events
  Events --> Audio
  Events --> Render
  Events --> UI
  State -- read-only --> Render
  State -- read-only --> UI
```

The design rests on a **strict split between rules and presentation**:

- **`sim.js`** owns every gameplay decision.
  - It takes an input snapshot (`{ left, right, thrust, fire }`) and a time delta, mutates the run state, and appends **events** describing what happened.
  - It never touches the DOM, so it runs unchanged in Node for headless checks.
- **`game.js`** and its modules never decide gameplay. They:
  - turns input into the snapshot,
  - drives the simulation,
  - reads the state to draw it,
  - turns events into sound, particles, popups and screen-reader announcements.

### 3.3 Frame flow

1. **`requestAnimationFrame`** calls `frame(now)`. The real delta is capped at 0.1 s.
2. **`Sim.advance(run, held, dt)`** adds the delta to an accumulator and runs `step()` at a **fixed 1/120 s** as many times as needed.
3. **`handleEvents(run.events.splice(0))`** drains the event queue and turns each event into sound, effects and announcements.
4. **Effects** (particles, popups, banners, shake, parallax) advance by the real delta. They're cosmetic only.
5. **`render()`** draws the frame, then the cockpit view from the same state, and **`updateHud()`** writes only the HUD values that changed.
6. **Paused or hidden:** when paused, the loop draws one frame and stops. When the tab is hidden it's cancelled. Neither consumes CPU while idle.

### 3.4 Order of operations in one simulation step

1. Streak expiry check, and the running ship power's clock (real time). While Chrono Drive runs, the world's clock for steps 4 and 5 is slowed to `worldScale` (0.25). Gravity Crush's shockwave (`releaseCrush()`) goes off here as its clock runs out. So does Phantom Shift's: its route advances and marks targets here (`markPhantom()`), and they're hit as its clock runs out (`releasePhantom()`). **While Phantom Shift runs** (`phased()`), the step stops after step 2: fire presses are swallowed and nothing else moves, counts down or collides.
2. Ship flight (rotate, thrust, drag, speed cap, move, wrap) and invulnerability countdown.
3. Firing: a new press of Fire (detected against the previous step) queues one shot that fires once the cooldown allows. With rapid fire, holding Fire fires at the higher rate, and the cooldown carries its remainder so the rate is exact for any step size.
4. **Sentinels** (`updateSentinels()`, the Talon's power): each one with rounds left turns towards its target's lead and fires a round into the shot list. Then move shots (expire after their lifetime; an unspent gun shot resets the Talon's chain) and rocks (wrap, spin; on the world's clock).
5. Alien update (on the world's clock) (spawn timer, weave or stalk, charge and fire, plant mines, leave), bolt flight (rocks stop bolts, timeout), mines (`updateMines()`: arming, waking, the pull, and the shared beat on `mineClock`), and buoy timers (ticks, detonation).
6. **Death ray** (`updateDeathRay()`): charge countdown, then the beam's hits on rocks (two hits each), the alien, buoys, pickups, bolts and mines. While it fires, step 2 ignores turning.
7. **Shots versus targets:** alien first, then buoys, then mines, then rocks. Each shot stops at its first hit, except on a ricochet rock (diamond), where it is reflected off the struck face and flies on.
8. **Homing missiles:** air push, lock-on (alien first), steering and hits on the locked target.
9. Halo diamonds versus bolts and mines, ship versus bolts, ship versus mines, ship versus rocks, then ship versus alien. Any lethal contact goes through `hurtShip()`, which spends a shield if there is one and otherwise costs a life.
10. **Ship power charge** (`chargePower()`): the passive rate, then the design's own rules (the Wraith's speed, near misses and gaps between rocks, the Mantis's crowd of rocks). It runs after the hits, so a pass only scores with the ship still in one piece. Kills (top speed, close, halo, long shot) are counted in `destroyRock()` through `powerOnKill()`, and the shield's absorb in `hurtShip()` through `powerOnAbsorb()`. The Talon's hits are counted in step 7: `powerOnShot()` (the chain) and `powerOnAlienShot()`.
11. Buoy and shield pickup, then shockwave growth and its hits, then radioactive clouds and their hits (including clouds born this step).
12. Remove dead shots, rocks and buoys.
13. Respawn or game-over handling.
14. Wave clear and next-wave countdown. Power-ups are left as they are.

### 3.5 Simulation events

| Event | Emitted when | Used by the shell for |
|---|---|---|
| `waveStart` / `waveClear` | a wave begins / its last rock is gone | banner, chime, announcement |
| `shot` | a shot is fired | shot sound |
| `ricochet` | a shot glances off a diamond (after its hit) | ricochet whine, sparks along the new heading |
| `cloudSpawn` | a hit on uranium leaves a radioactive cloud | green specks; the cloud is drawn from `run.clouds` |
| `cloudTouch` | something touches a cloud for the first time (`harmed` false for a diamond) | acid hiss (throttled), green sparks if harmed |
| `rockDamaged` | a tough rock is chipped | flash, sparks, chip sound by material ("tink" for diamond) |
| `rockDestroyed` | a rock breaks | impact sound by size and material, debris, score popup, shake |
| `streakEnd` | the multiplier drops back to ×1 | (HUD reads state directly) |
| `shipDestroyed` / `respawn` / `respawnBlocked` | life lost / ship back / no safe point yet | explosion, chime, announcement |
| `lifeGained` / `repairBonus` | the repair meter fills (below / at the lives cap) | fanfare or bonus jingle, "EXTRA LIFE" or "+2,000" popup, green HUD glow, announcement |
| `repairLost` | a lost life drains the repair meter | red flash on the meter |
| `alienSpawn` / `alienDestroyed` / `alienLeft` | alien ship lifecycle (`alienType` names the type; `cargo` is the kind of a buoy a Scavenger had aboard) | hum, burst in the type's colours, "+1,000" popup, announcement naming the type |
| `alienSpawn` (Hunter) | the Hunter appears | radio alert and spoken "Warning. Hunter inbound." |
| `alienCharge` / `boltFired` | the Hunter charges / fires a bolt | rising whine / plasma snap, sparks, announcement |
| `boltEnd` | a bolt is gone (`reason`: `ship`, `shield`, `halo`, `missile`, `ray`, `rock` or `expired`) | pop and red sparks (unless it hit the ship or shield), announcement for a missile or halo save |
| `minePlanted` | a Saboteur drops a mine (`first`: the first of its pass) | clunk, orange sparks, announcement for the first |
| `mineBeep` | one beat of the mines' shared clock (`loud` while any is awake) | one soft or loud beep for all of them |
| `mineWake` / `minePull` | a mine wakes (ship within 100) / its magnet switches on | rising whine, red sparks, "Mine activated!" (the lightning is drawn from the mine's mode) |
| `mineEnd` | a mine is gone (`reason`: `ship`, `shield`, `grace`, `halo`, `shot`, `ray`, `nuke`, `blast` or `expired`) | on the ship: a full explosion (`mineExplosion()`: fireball, shock ring and flash, plates, embers), boom and shake; otherwise the same, small, with a pop; `expired` just fizzles |
| `alienLeaving` | a Hunter starts withdrawing, or a Scavenger gives up with no loot left in reach | announcement |
| `tractorBeam` / `tractorLost` | a Scavenger starts pulling loot (`buoyId` is its id, `kind`, `source` is `buoy` or `pickup`) / what it pulled is gone | tractor hum and announcement / hum stops |
| `buoyStolen` | a Scavenger takes loot aboard (`kind`, `source`); a stolen pickup returns with `shieldDrop` (`stolen: true`) when it's shot down | sucking blip, "STOLEN" popup, red sparks, announcement |

| `buoySpawn` / `buoyTick` / `buoyPicked` / `buoyExploded` | buoy lifecycle (`kind` is `nuke`, `rapid`, `missiles` or `deathray`) | pings, beeps, pickup chime, overclock whine or clunks, "NUKE +1", "RAPID FIRE", "HOMING MISSILES" or "DEATH RAY" popup plus "+2,000" (`points`; `full` when missiles or death rays were already full; `deathRays` is the count), blast effects |
| `nuke` | a nuke is used | flash, fireball, fire ring and embers, sound, announcement |
| `missileLaunch` / `missileBoost` | a missile is pushed out / its engine ignites | air hiss and puff / rocket roar |
| `missileLock` | a missile picks a target (`retarget` when it changes in flight) | lock beep, crosshair zoom |
| `missileHit` / `missileFizzle` | a missile hits its target / expires | explosion, sparks, shake / smoke puff |
| `missilesLost` | unlaunched missiles are removed (ship lost) | (HUD reads state directly) |
| `rayCharge` / `rayFire` / `rayEnd` | the death ray starts charging (`deathRays` left) / the beam leaves the nose (`x`, `y` to `x1`, `y1`, `angle`) / the beam is over | charging buzz and announcement / beam drone, crack, flash, shake / – |
| `rayHit` | the beam destroyed something (`target`: `rock`, `alien`, `buoy` or `pickup`; `kind` for loot) | sizzle, blue and white sparks, announcement for destroyed loot |
| `deathRayLost` | death ray shots removed with the ship (`active` when a charge or beam was cut off) | ray sound stops |
| `powerGain` | the ship power gains charge from one of the design's actions (`reason`: `chain`, `longKill` or `alienKill` for the Talon; `buoy`, `buoyLate`, `shield` or `halo` for the Corsair; `shard` for any ship; `nearMiss`, `closeMiss`, `thread` or `fastKill` for the Wraith; `nearKill`, `closeKill`, `haloKill` or `shieldAbsorb` for the Mantis; `amount` in %) | popup such as "LONG SHOT +2%" (amber), "NEAR MISS +6%" (cyan) or "POINT BLANK +6%" (magenta) |
| `powerReady` | the meter reaches 100% (`id`, `name`) | chime, spoken "Sentinels are ready.", "Chrono Drive ready." or "Gravity Crush is ready.", popup, HUD flash, announcement |
| `powerStart` / `powerEnd` | the power is set off (`duration`, `angle`; `targets`: the caught `{ kind, id }` list for Gravity Crush; `sentinels`: the `{ id, x, y, side }` posts for Sentinels) / its effect is over (`reason`: `expired`, `shipLost`, or `spent` when both sentinels are out of rounds) | Sentinels: launch, landing and unfolding / the rest fold away with a wind-down. Chrono Drive: black hole, slow-motion look / wormhole exit and sonic boom (when it expires), or a quick return to normal. Gravity Crush: open core, throb, lightning and warped space / silence (the wave has its own event) |
| `phantomMark` | Phantom Shift's specter passes through a target (`kind`, `id`, `x`, `y`; `n`: its place on the route, `of`: how many) | rising crystal "ting", mint sparks |
| `phantomBlast` | time returns (`x`, `y` of the ship; `hits`: each marked target hit, `{ kind, id, x, y, r }`) | dimension sucked shut, layered booms, bursts from within, flash, ring, shake |
| `shardDrop` / `shardPicked` | a destroyed rock leaves an energy shard (any ship; `id`, `x`, `y`) / the ship collects one | (drawn from `run.shards`) / blip and sparks |
| `sentinelShot` | a sentinel fires a round (`id`, `x`, `y` at the muzzle, `angle`, `barrel`: −1 or 1, `ammo` left) | "tchak", recoil, muzzle flash and sparks |
| `sentinelSpent` | a sentinel has fired its last round (`id`, `x`, `y`) | it folds up and fades, wind-down sound |
| `crushCatch` | Gravity Crush catches a target after it was set off (`kind`, `id`, `x`, `y`) | a lightning strike sound, sparks at the target |
| `crushWave` | Gravity Crush's shockwave (`x`, `y`; `hits`: each target hit, `{ kind, x, y }`; `flung`: how many rocks were flung) | bass explosion, violet shockwave rings and flash, view punch, shake, sparks on each target |
| `rapidFireEnd` | rapid fire runs out or the ship is lost (`reason`) | power-down sound and announcement (when it runs out) |
| `shieldDrop` / `shieldEquipped` / `shieldBonus` | shield pickup lifecycle (`kind` is `electric` or `halo`) | chime, "SHIELD" popup plus "+1,000", or "+1,000" alone for a duplicate (`points`), announcement |
| `haloEquipped` / `haloHit` / `haloLost` | halo picked up or refilled / a diamond hit a rock / halo spent or ship lost | crystal chime and "KINETIC HALO" popup plus "+1,000", crystal shatter and sparks, fade |
| `shieldAbsorbed` | a shield took a hit | *bzzzzt*, electric sparks, small shake, announcement |
| `gameOver` | the run ends | Run over screen |

### 3.6 Public interfaces

**`mount`** (exported by game.js, also `window.ShardDrift.mount`):

- `mount(element)` builds the game inside `element` and returns an instance.
  - Mounting twice on the same element destroys the previous instance first, so there's never a duplicate canvas.
- `instance.destroy()` stops the loop, removes every listener, closes audio and clears the DOM.
- Read-only hooks: `instance.mode` (`ready` | `playing` | `paused` | `over`), `instance.run` (the live sim state) and `instance.loopActive`. The instance is also reachable as `element.__shardDrift`, which automated checks use.

**`ShardDriftSim`** (sim.js; `window.ShardDriftSim` in the browser, `module.exports` in Node):

- `TUNING`: every gameplay constant (see [section 5](#5-tuning-reference)).
- `createRun({ seed?, startWave?, ship? })`, `step(state, input, dt)`, `advance(state, input, frameDt)`. `ship` is the design id from `ships.js`; it decides the run's power (`state.power`, `null` for a design without one).
- `activatePower(state)` sets off a charged power and returns `false` when it can't. `powerDef(design)` gives a design's power settings (or `null`), and `worldScale(state)` the world's clock (0.25 while Chrono Drive runs, otherwise 1). `edgeDist(ship, x, y, r)` is the distance from the ship's centre to an object's edge (Gravity Crush's measure).
- **Phantom Shift's state:** `phased(state)` is true while it runs; `worldScale()` is 0 then. `state.power.phantom` is `{ t, ax, ay, legs, targets }`: the anchor (`ax`, `ay`, where the ship was), the route's `legs` (each a spiral arc in polar terms round the anchor, `r0`/`th0` to `r1`/`th1`, timed `t0` to `t1` by its length; the last, `back`, homes in on the ship) and the `targets` (`{ kind, ref, id, marked }`). Marked objects carry `marked: true` until time returns. `phantomAt(state, t?)` gives the specter's place and heading at any time of the shift (`out`: false while it's with the ship). `state.shards` holds the energy shards (`{ id, x, y, vx, vy, life }`), dropped in `destroyRock()` (`dropShard()`, any ship with a power, while `power.shards.enabled`) and collected in `pickUpShards()`, which adds `power.shards.charge`. `powerOnPickup()` counts the Corsair's buoys, shields and halos. Missiles, the nuke and the death ray return `false` while phased, and `proximity()` reports nothing.
- **Sentinels' state:** while they're out, `state.power.sentinels` is a list of `{ id, side, x, y, aim, ammo, cool, barrel, target }` (`cool`: seconds to its next round; `target`: `'r' + rock id` or `'a' + alien id`). Their rounds are ordinary entries in `state.shots` with `sentinel` (its id) and `target` set; `sentinelClaims()` counts the rounds in flight at each target. `leadTime()` solves for where a round meets a moving target. `state.power.chain` is the Talon's run of gun hits, and gun shots carry `scored` once they count. `killShip()` doesn't end the power while sentinels are out.
- **Gravity Crush's state:** while it compresses, `state.power.crush` is `{ t, targets }`. `catchTargets()` runs on every step of it, catching new arrivals while fewer than 10 are held (and dropping destroyed ones). Each target keeps `ref` (the rock or alien), its `angle` and start distance `d0` round the ship, its ring distance `d1`, its old velocity, when it was caught (`t0`) and its own `gather` time (0.7 s, or what is left before the wave). The shockwave's hit passes `noCloud` to `hitRock()`. Caught objects carry `held: true`: a held alien's AI is paused, and the proximity alert skips held objects. A flung rock carries `cruise`, the speed it slows back to (`easeFlung()`). `state.killSource` is `'halo'` while the halo strikes, and `'shot'` or `'sentinel'` while a gun or sentinel round hits a rock, so `powerOnKill()` can tell.
- `useNuke(state)`, `launchMissile(state)` and `fireDeathRay(state)` return `false` when they can't fire. `rayGeometry(state)` gives the death ray beam's ends while it fires (`null` otherwise).
- Helpers used by the shell and tests: `startWave`, `spawnAlien` (optionally with a type), `alienDef`, `pickAlienType`, `detonateBuoy`, `addRock`, `pickMaterial`, `destroyRock`, `findSafePoint`, `waveRockCount`, `waveSpeedScale`, `wrapCoord`, `wrapDelta`, `wrappedDist2`, `mulberry32`.

---

## 4. Technical overview

### 4.1 Timing and determinism

- **Fixed step:** the simulation runs at a fixed **120 Hz** through an accumulator, with a small epsilon so float rounding never drops a step.
  - Flight, fire cadence and all timers are therefore identical at 60, 120 or 144 Hz.
  - Verified: the same path and exactly 18 shots in 3 s at all three rates, and exactly 6.0 shots/s with even spacing through the real browser loop.
- **Frame cap:** each frame's delta is capped at 0.1 s, so a stalled tab can't teleport objects or cause a long catch-up.
- **Seeded randomness:** each run has its own seeded PRNG (`mulberry32`), so `createRun({ seed })` is reproducible. Cosmetic randomness in the renderer (particles, flicker) uses `Math.random` and never affects gameplay.

### 4.2 Wraparound and collisions

- **Shapes:** all collisions are circle tests. Each rock's collision circle is 0.9× its drawn radius, which is slightly forgiving.
- **Distances across edges:** `wrappedDist2` uses the shortest delta on each axis, `d - size * round(d / size)`, so objects touching across an edge collide.
- **Drawing across edges:** objects near an edge are drawn up to four times (`forWrapped`), so what you see matches what collides.
- **Aliens don't wrap**, so they're drawn once, except the Hunter: once it has entered (and until it leaves) it wraps like the ship, and `drawAlien()` draws it on both sides while it crosses an edge. Its collisions only count while part of it is inside the arena, which prevents hits from an alien that's still off screen.

### 4.3 Rendering

- **Canvas setup:** one `<canvas>`. Its backing store is sized to the arena box × `devicePixelRatio` (capped at 2) and kept in sync by a `ResizeObserver`.
- **Coordinates:** everything is drawn in the 960 × 720 logical space through a single transform.
- **Draw order** keeps the important objects readable:
  1. background gradient, starfield and the wave's backdrop body,
  2. debris,
  3. rocks,
  4. buoys, shield pickups and shockwaves,
  5. alien,
  6. shots and homing missiles,
  7. ship (with its death ray charge sphere or beam), then missile explosions and target crosshairs,
  8. exhaust, trails and smoke (translucent),
  9. nuke fire ring, fireball and flash, then the death ray's flash,
  10. score popups,
  11. banners.
- **Rocks** are generated procedurally from each rock's seed, size and material, then cached by rock ID.
  - **Every material except diamond** is a lumpy body. Their outline is a smooth radius function built from a few random harmonics (plus an impact bite on large rocks), stretched more the smaller the rock. The mean radius stays close to the gameplay radius, so collisions still look fair.
  - **Surface texture:** on a rock's first draw, `bakeRockTexture()` paints its surface into an offscreen canvas, pixel by pixel:
    - albedo from layered value noise (mottling plus fine grain),
    - impact craters with dark floors and bright raised rims,
    - mineral patches (pale dust on stone, rust on iron, malachite on copper),
    - speckles, darkening towards the edge, and thin mineral veins.

    Colours and texture settings per material are in `SURFACES` (crater count, depth and size, grain, speckle, sheen, rim). The texture is baked at up to 1.6 texture pixels per arena unit. A full wave bakes within one normal frame.
  - **Lighting:** each frame, the texture is drawn rotated with the rock. Then a light from the upper left, fixed on screen, is drawn over it: a warm highlight fading to a deep shadow on the far side. Iron, copper, uranium and obsidian also get a metallic or glassy glint. So the craters turn with the rock while the light stays put.
  - **Glowing rocks:** a material with `glow` in `SURFACES` also gets a self-lit layer, baked with the texture and added over the lighting (additive blending), so it shines on the shadow side too. Uranium uses the `ore` mode: the glow follows the light parts of the noise, leaving dark round inclusions. Obsidian uses `bolts`: branching lightning cracks. The layer breathes (uranium) or flickers in surges (obsidian), and an optional `aura` adds a faint halo outside the rim. Under reduced motion the glow holds steady.
  - **Diamonds** stay faceted crystals: a triangle fan with white seams, an inner refraction glow, the same fixed light (softer, since the crystal is translucent), fracture lines once chipped, and a glint.
- **Ship:** vector art from `ships.js`, drawn at 1.35× scale; the hitbox is set separately in `TUNING.ship`. Each design (`talon`, `wraith`, `mantis`, `corsair`) is a painter plus its engine exits (where exhaust particles start, also on the title animation), exhaust colour and two missile hardpoints. `paintPlayerShip(g, id, ship, { t, rm })` draws one at the origin, nose along +x; `paintMissile()` draws both the hardpoint missiles and those in flight. The choice is kept in `shipId` (saved under `shardDrift.ship`) and can only change while the title or Run over screen is up.
  - **Picker:** a `role="radiogroup"` of tile buttons (`role="radio"`, roving `tabindex`, arrow keys). The tiles' canvases are drawn from the main animation loop while either screen is showing, at up to 2× pixel density.
- **Rapid fire:** shots fired while it's active carry a `rapid` flag and are drawn magenta. The ship's gun (cannon tips, rails, coil or wingtip pods, by design) glows with a pulse under 3 Hz, held steady under reduced motion.
- **Kinetic halo:** a faint dashed orbit, plus each remaining diamond drawn as a small faceted gem pointing along its direction of travel, with a short motion trail (no trail under reduced motion). Positions come from `Sim.haloPositions()`, so what you see is exactly what collides.
- **Death ray** (`deathray.js`): `paintRayCharge()` draws the charging sphere (a radial glow, three crackling rings and arcs into the hull, shrinking to a white point for the last fifth, `chargeShape()`), and `paintRayBeam()` the beam along +x from the nose: four additive layers (wide glow, inner glow, blue body, white core), three jagged arcs and flares at both ends, with brightness from `beamLevel()` (snaps on, fades over the last fifth). `Sim.rayGeometry(run)` gives the beam's ends, so the picture matches what it hits. The cockpit gets the same helpers through its `ray` option.
- **Homing missiles:** one small missile shape (white body, orange band, red nose and fins) is used for both armed missiles under the ship's flanks and flying ones, which add a flickering flame. Boosting missiles shed flame and smoke particles. Each locked target gets one red crosshair that zooms in on lock and turns slowly (held still under reduced motion).
- **Shield:** two jagged rings of arcs, redrawn with fresh random jitter every frame so they crackle. Under reduced motion they use a steady, gentler wobble instead. The rings are deliberately different from the smooth cyan ring that shows respawn invulnerability.
- **Starfield:** three parallax layers driven by the ship's velocity.
- **Backdrop body** (`sky.js`): one per wave, from twelve kinds, in an order shuffled per run.
  - **Painting:** planets and the red giant are shaded pixel by pixel from 3D value noise on the sphere, so nothing tiles or stretches. The light comes from the upper left, as it does for the rocks, with atmosphere rims, ocean glints and night-side city lights. The rings, comet, pulsar remnant, cube and black hole are drawn with canvas paths.
  - **Cost:** each body is painted once into an offscreen canvas, a few milliseconds per frame (3 ms while playing, 6 ms on the title screen), so painting never stalls a frame. The next wave's body is painted ahead of time. Each frame then draws one image, plus small live touches: pulsar beams, the cube's lights, clumps orbiting the black hole and the red giant's breathing corona.
  - **Dimming:** a dark silhouette hides the stars behind solid bodies. The body itself is drawn at about half strength.
  - **Movement:** it drifts slightly with the ship, far less than the stars, and never by more than 24 units.
  - **Change-over:** 1.5 s fade out, 2.5 s fade in.
  - **Cockpit view:** the cockpit draws the same painting at a fixed elevation and its arena bearing.
- **Nuke** (`nuke.js`): one description of the explosion that both views draw from, so they always match.
  - **Timing:** the flash is gone in 0.3 s. The fire ring reaches the arena's farthest corner from the blast in 2.2 s, its radius growing as t^0.55, so it bursts out fast and slows as it spreads, like a real blast wave. The fireball cools away over 2 s.
  - **Colour:** `fireColor(heat)` runs from white-hot through yellow, orange and red to dark smoke. Fire is drawn additively, so it lights up what it passes over; cooled smoke is drawn normally, so it dims.
  - **Shape:** a few random waves per blast make the ring ragged. A second, finer set (four unrelated frequencies, one-sided) makes the flame tongues, irregular and flickering. Both drift over time, except under reduced motion.
  - **On the arena:** layers from the inside out: a fading afterglow, the burning band (deep red to yellow), the flame tongues and a white-hot leading edge. The fireball is a glowing core with billows that fade as it cools.
  - **Buoy blasts** reuse the fireball: `createBlastFire()` and `blastFireState()` give the same state shape as the nuke, holding only a fireball. Its drawn edge follows the shockwave's hit radius (× 1.15, since the glow fades towards its rim) while it grows, then swells slightly and cools over `BLAST.cool` (1.1 s).
  - **In the cockpit view:** for each bearing, the view line is intersected with the ring to find how far away the front is. The flame wall stands there, its height following the same tongue shape as on the arena, over a dull red glow on the near side. It's depth-sorted with everything else, and being inside the fireball tints the whole view.
- **Chrono Drive** (`game.js`, from `run.power` and the `chrono` effect state, which eases in over 0.25 s and out over 0.45 s): `drawStarStreaks()` replaces the starfield with lines along the ship's motion; `drawChronoWorld()` desaturates everything drawn so far with a grey `saturation` fill plus a cold vignette, before shots, missiles and the ship, which keep their colour; `drawGhosts()` drops an afterimage every 0.085 s (six at most, each fading over 0.5 s), a cyan silhouette of the ship baked once per design; and `drawChronoRings()` draws the sonic boom's rings, wrapped across the edges. On entry, `chrono.enter` drives a 1 s black hole that follows the ship: `render()` shrinks the world by up to 10% and twists it by up to 0.16 rad round the ship until the gulp at 0.65 s, then lets it snap back with a small rebound (not under reduced motion). `drawBlackHole()` draws the darkness closing in, 90 specks (30 under reduced motion) spiralling in as short streaks (`makeSpecks()`, `speckAt()`), the accretion disc, the black horizon with its photon ring, and after the gulp a flash and a violet ring. The star streaks point inwards during the pull, and the cockpit's `drawBlackHoleView()` shows it edge-on. Over the last 0.8 s, `drawWormhole()` draws the tunnel (a vignette closing on the ship and six spiralling cyan and violet rings), and the star streaks bend towards the ship. On the exit, `chrono.burst` drives a 1.1 s burst: a zoom punch in `render()` (the world starts 9% larger, centred on the ship, and settles back over 0.5 s; not under reduced motion), and `drawChronoBurst()` draws the white flash, 28 light rays and red, green and blue rings at slightly different radii. Meanwhile the stars streak outward from the ship and shrink back. Reduced motion keeps the flash faint and the streaks short. In the cockpit, `drawChronoView()` desaturates the view under a breathing cyan frame, and `drawPower()` draws the gauge.
- **Phantom Shift** (`game.js`, the `phantom` effect state, timings in `PHANTOM_FX`): `drawPhantomWorld()` runs after the shots and missiles, over everything drawn so far. Clipped to a circle spreading from the anchor over 0.32 s (with its wrapped copies), it drains the colour with a grey `saturation` fill, then tints it with a mint `color` fill, adds a vignette and 1-unit scanlines every 4 units, a bright edge on the spreading circle, and two to four slices of the canvas copied a little sideways each frame. `drawShip()` draws the phased ship at reduced, flickering alpha between two mint silhouettes (`ghostSprite()` now takes a colour). `drawPhantomMarks()` draws each marked object's sigil, cracks and core glow with `lighter`. `drawPhantomSpecter()` samples `Sim.phantomAt()` for the dotted route ahead, strokes the trail (0.4 s of places) in two passes, drops an afterimage every 0.04 s (fading over 0.36 s), and draws the specter's sprite in a glow. `drawPhantomBlasts()` (0.8 s each) and `drawPhantomSnap()` (0.55 s) draw the return. Shards are drawn by `drawShards()` and `paintShard()`. In the cockpit, `drawPhantomView()` tints the view, re-projects the marked targets and the specter as glows, and draws the flash; shards are items there too.
- **Sentinels** (`game.js`, the `sentry` list, timings in `SENTRY_FX`; artwork `paintSentinel()` in `ships.js`, drawn at 1.3×): `game.js` keeps its own copy of each turret from `powerStart` until it has folded away, following the sim's aim, rounds and target each frame. `sentryPlace()` flies it out from the ship over 0.32 s (eased, with a hop in size and a tumble), `sentryUnfold()` opens it over the rest of the deploy time and folds it over 0.35 s when it shuts down, and `sentryAlpha()` fades it out. `drawSentinels()` draws, under the shots, the landing ring (0.4 s), the flight streak, the dashed sight line and rotating brackets on its target (`sentryTargetPos()`), the time-left arc and the turret. `paintSentinel()` draws the three claws, the hexagonal base, the ring of round pips, the turret head with its visor and eye, the twin barrels with recoil (0.1 s) and the muzzle flash (0.07 s). Sentinel rounds use amber tracer colours in both views. In the cockpit, `collectRun()` adds each sentinel as an item and `art.sentinel` turns its aim against the view.
- **Gravity Crush** (`game.js`, from `run.power.crush` and the `crush` effect state; timings in `CRUSH_FX`): the Mantis's core is drawn by `mantisCore()` in `ships.js`, opened by `crush.core` (0 to 1: open in 0.18 s, closed over 0.8 s) through the `core` option of `paintPlayerShip()`. `drawCrushField()` draws the gravity sphere under everything else. Its radius (`crushSphere()`) pops out to the reach in 0.14 s and implodes to a fifth of it over the last 0.14 s. It draws the dark well, the rim glow and the rim, six meridians of a globe tilted 0.45 rad (brighter on the front half) and two latitude rings, the inward lensing rings (wobbling circles; two under reduced motion), 70 specks spiralling in as streaks (`makeCrushSpecks()`; 24 under reduced motion), three random jagged sparks along the rim each frame, the dashed reach, and the core's flare during the implosion. `render()` pinches the world in by up to 6% round the ship, throbbing faster as it compresses, then punches it out by 8% after the wave (neither under reduced motion). `strikeLightning()` builds jagged paths with occasional forks from the core to each held target every 0.05 s, and `drawLightning()` strokes them in three passes (a wide violet glow, a violet core, a white filament). `drawCrushWaves()` draws the plasma blast from `plasmaState()` in `nuke.js` (`PLASMA`: a ring reaching 1.6 × the reach in 0.9 s, radius ∝ t^0.55; a fireball of 0.36 × the reach cooling over 1.15 s; a 0.22 s flash) with the nuke's `drawFireRing()` and `drawFireball()`, which take a colour function: `plasmaColor()` runs from white through pink, magenta and violet to an indigo haze. Under the ring it strokes a dark band, and for 0.4 s nine jagged rays of lightning (`blastRays()`) burst out to the ring. In the cockpit, `drawCrushView()` draws the violet well, the magenta frame, the lightning from the edges, the flash and the front as a widening ellipse.
- **Cockpit view** (`cockpit.js`): a second canvas under the arena, the same width and 20% of its height (960 × 144 logical units). It's drawn after the arena, from the same state.
  - **Camera:** at the ship's centre, 8 units above the plane of play, looking along the nose. In-plane objects therefore sit below the horizon, by an amount that falls off with distance.
  - **Projection:** a Panini projection (d = 1). The horizontal position is `2K·tan(θ/2)` for bearing θ, so ±90° lands on the panel edges (K = 240). Its vertical scale matches the horizontal one at every bearing, so balls stay round across the whole 180° field. A flat-lens projection on a panel this wide and short would either make everything fill the height or smear objects near the edges.
  - **Sizes:** each object is drawn as a ball of its own radius. Its width comes from the two bearings that just graze it, so apparent size falls off as 1 / distance and the gunsight's overlap is exact.
  - **Wraparound:** each object is drawn at its nearest copy across the seams. Objects fade out between 150 and 360 units (half the arena's height). The nearest copy can only switch at 360 units or more, so nothing pops in or out.
  - **Artwork:** rocks, the alien, buoys, pickups, halo diamonds and missiles use the arena's own paint functions (`paintTexturedRock()`, `paintAlien()` (which calls `paintAlienShip()` from `aliens.js`), `paintBuoy()` and so on). `game.js` points the shared drawing context at the cockpit canvas while they draw. The panel scales them, and missiles and halo diamonds are foreshortened along their direction of travel. Far objects shrink to a dot of their colour rather than vanishing.
  - **Light:** the warm nebula glow in the arena's upper left is treated as a sun at that bearing. Rocks are lit from its direction relative to your line of sight: lit head-on with it behind you, half-lit from the side, a thin rim when it's ahead.
  - **Proximity alert:** `Sim.proximity(state)` (read-only, in `sim.js`) returns `{ level, gap, ttc, kind }`: level −1 with no ship, then 0 to 3 (green, yellow, red, collision). For each rock, the alien (while on screen), each bolt and each cloud, it takes the wrapped gap between the hit radii, and the time until the relative straight-line paths bring them into contact. Level 3 is a time to contact of at most `TUNING.proximity.collisionTime`; otherwise the smallest gap is compared with `redGap` and `yellowGap`. `game.js` passes it to the cockpit, which draws the lamps (`drawProximity()`).
  - **Gunsight lock:** `predictShotTarget()` checks a shot fired now: from the muzzle, with the shot's speed plus the ship's velocity, against each rock's, the alien's and each buoy's drift and hit radius. That's the simulation's own collision rule, with straight-line motion.
  - **Checks:** `cockpit.js` has no imports, so `createCamera()` and `predictShotTarget()` can be loaded in Node. During development they were checked there: directions, wraparound, 1 / distance sizes, roundness, no pops at the seams, and the gunsight lock against the real simulation (see 4.10).

### 4.4 Audio

- **Engine:** all sound is synthesised with the Web Audio API. Each effect is short oscillator tones, filtered noise bursts or both.
- **Routing:** every sound goes into `master`, which feeds a clean path and the time-warp path (see Chrono Drive below). They meet in `out`, which holds the volume and mute. `clear` goes straight to `out`, for the power's own sounds, which must never be warped.
- **Start:** the `AudioContext` is created inside the Play click, because browsers only allow audio to start from a user action.
- **Spoken warnings:** the Hunter's arrival is announced with the Web Speech API (`speechSynthesis`), which uses the voices already on the device; nothing is downloaded. `audio.js` picks a male English voice from a ranked list of known male voice names (`MALE_VOICES`: Daniel first, then Google UK English Male, Microsoft Ryan/Guy/George/David/Mark, Arthur, Oliver, Alex, Fred and others); known female voices are never chosen. Browsers fill the voice list late (Chrome only after `voiceschanged`), so the choice is made when the list arrives, and a warning raised before then waits up to 0.4 s for it instead of falling back to the system default voice, which is often female. On a device with no male English voice, the default voice is used at a much lower pitch. It speaks only while sound is live, and cancels speech when the game is muted, paused or closed. Some browsers (iOS Safari) only allow speech after one utterance that started inside a tap, so `ensure()`, which runs inside the Play click, speaks a silent one first.
- **Continuous sounds:** the thruster rumble, the alien hum and the shield hum are loops that run constantly and are switched on and off with gain nodes. The shield hum is two slightly detuned low sawtooths through a low-pass filter at 340 Hz, with a slow, gentle shimmer, kept quiet so it stays in the background.
- **Rock explosions** (`rockBreak()`): a broken rock is a real blast, built from layers:
  - a sharp **crack** (band-passed noise, 20–40 ms);
  - a heavy **body**: brown and white noise through two low-passes whose cutoff falls as it dies away, driven into a soft clipper (tanh) while it's loud, for a dense "whump";
  - a **sub-bass thump**: a sine dropping in pitch;
  - **debris** pattering down for a fraction of a second after the blast, as short filtered noise grains;
  - for large rocks, a low **rumble** rolling on afterwards.
  - **Size:** large rocks are deep and long (about 1 s), medium ones shorter and higher, and small ones are a quick, punchy pop (about 0.3 s).
  - **Variations:** every break picks one of four variants at random (clean; double, a second smaller blast 50–110 ms later; crumbling, twice the debris over a longer spread; deep, darker and longer), with up to ±12% random pitch and ±15% length on top, so no two sound alike.
  - **Panning:** each break is panned towards the side of the arena where the rock was.
  - **Mixing:** all rock sounds go through their own compressor, which glues the layers together and keeps a chain of breaks (the death ray, a blast) from clipping. Breaks that pile up within 80 ms are thinned: from the fourth they're quieter and skip the debris and extras, and past eight they're dropped. A large rock is about as loud as a buoy blast, and small ones a little quieter.
- **Material voices** over the blast (`ROCK_MATERIALS` for brightness, length, depth and debris; `rockExtra()` for the rest):
  - **Stone:** the plain blast with gritty gravel debris.
  - **Iron:** darker and longer, with a low, low-passed inharmonic groan of tearing steel, a short grinding screech and fine metallic shrapnel. It's heavy rather than tinny.
  - **Copper:** a warm metallic "whomp" (a resonant filter sweeping down) over a soft, slowly beating low hum.
  - **Diamond:** brighter and shorter, with a shimmering hiss and a shower of glassy pings.
  - **Uranium:** the deepest and most muffled, the longest blast, then a Geiger counter's crackle.
  - **Obsidian:** a hard glassy snap, an electric zing and splinters ticking apart.
- **Chips** (`rockChip()`, a hit that doesn't break a tough rock): a solid knock (a low thud) with the material's ring: a tight metallic "tak" for iron, a softer ring for copper, Geiger ticks for uranium, a snap for obsidian, and a hard crystalline "tink" for diamond. It's clearly not a break.
- **Proximity alert** (`proxCaution`, `proxWarning`, `proxPanic`, driven by `updateProxAlarm()` in `game.js` from `Sim.proximity()` each frame): short low-passed beeps through `beep()`. Caution is sines at 660 then 880 Hz. Warning is two triangle beeps at 540 Hz, quieter for the 1.5 s reminders. Panic is square beeps alternating 1,020 / 760 Hz every 0.13 s.
- **Radioactive cloud contact** (`acid`): looping noise through a band-pass sinking from 5.2 to 2.3 kHz over 0.75 s, high-passed, with nine tiny random high-passed pops for the fizz.
- **Death ray** (`rayCharge`, `rayFire`, `rayStop`, `rayHit`): the charge is two detuned sawtooths climbing from 55 to 165 Hz through a rising band-pass, chopped by a square LFO that speeds up from 28 to 70 Hz, a thin sine whine rising to 1.3 kHz, random high-passed crackles, and a falling triangle "suck" (1.4 kHz to 140 Hz) as the sphere collapses. The beam opens with a high-passed noise crack and a falling square, then holds a deep drone for as long as it fires: sawtooths at 48 and 48.6 Hz with a tritone (67.9 Hz) and a 96 Hz square, through a resonant low-pass that wobbles and closes, over a sagging 40 to 30 Hz sub-bass and band-passed noise chopped at 55 Hz. Its nodes are kept so a pause or a lost ship cuts them off, and resuming restarts the remaining part.
- **Ship powers:** `powerReady(phrase)` plays a glassy rising chime (E5, B5, E6, B6 sines with soft triangle overtones), then speaks the phrase `game.js` gives it: "<name> ready." unless `POWER_VOICE` has its own ("Sentinels are ready.", "Gravity Crush is ready.", "Phantom Shift is ready.").
- **Phantom Shift** (`phantomStart`, `phantomMark`, `phantomBlast`, `phantomStop`, `shard`): the entry is a band-pass sweeping up from 300 Hz to 5 kHz, then a sine dropping from 110 to 32 Hz, a low-passed triangle and a falling noise. The stopped-time bed, on its own bus faded in over 0.4 s and kept to be cut off: pairs of slightly detuned sines on E2, B2, G3, D4 and E4, each swelled by its own slow LFO; a high sine hopping across a pentatonic scale every 0.12 s; band-passed noise wind; and a sine heartbeat (62 then 55 Hz) every 0.75 s. A mark is a band-passed noise whoosh with a sine and triangle "ting" stepping up a major pentatonic scale from E5 with each target. The return fades the bed over 0.15 s under a falling band-pass rush and a sawtooth drop, then a high-passed snap and a 140 to 30 Hz sine, a low rumble, and for each target (up to six, 35 ms apart and randomly panned) a band-passed noise burst, a sine thump and a triangle crack. A shard is two quick sines (G6, D7). Muting, a new run and game over cut it off.
- **Sentinels** (`sentinelDeploy`, `sentinelShot`, `sentinelDown`), panned through `panOut()`: the deploy is, for each pod, a band-passed pneumatic thunk with a sine knock, a low-passed sawtooth whir rising from 220 to 640 Hz during its flight, then on landing a band-passed square clamp, a high-passed tick and a sine knock, a band-passed servo sweep (300 to 900 Hz), and a two-note triangle chirp (880 then 1,320 Hz). A round is a band-passed square falling from 1.7 kHz to 380 Hz, a high-passed noise snap and a 210 to 70 Hz sine thump, panned by where it was fired, peaking a little above the ship's own shot. The wind-down is a low-passed sawtooth falling from 700 to 160 Hz, a click and a low knock.
- **Gravity Crush** (`crushStart`, `crushEnd`, `crushStop`), all on the clear path:
  - **Start:** the core unlocks: a falling square "clunk" (150 to 70 Hz) and a band-passed hiss. The throb is a sine sub and two detuned sawtooths (40 to 58 Hz and 55 to 83 Hz) through a resonant low-pass opening from 140 to 420 Hz, pulsed by an LFO speeding up from 3 to 11 Hz. Under it, brown noise through a low-pass opening from 120 to 900 Hz swells. Its nodes are kept so a lost ship cuts them off.
  - **Lightning:** `crackle()` builds two seconds of sparse, sharp discharges once (noise bursts of 0.3 to 4 ms with a hard attack and fast decay, at random strengths, some in quick clusters). `crackleBed()` loops it high-passed at 2.4 kHz for the whole compression, swelling and swung round the stereo field by a 3.3 Hz LFO. Each strike (`arc()`) is a 12 ms high-passed snap, the crackle through a 1.8 kHz high-pass and a resonant peak at 3.5 to 6 kHz, and a high-passed sawtooth buzz at 95 to 150 Hz, at a random pan. Three strikes open it, then one more for each target, up to 16; `crushZap()` adds one for each late catch.
  - **The shockwave:** a band-passed crack, a huge low-passed brown-noise thump (1 kHz to 40 Hz), sub sines dropping from 88 to 22 Hz and from 62 to 20 Hz, a low-passed sawtooth growl, a sine swell from 48 to 24 Hz, a deep `whoosh()` rushing out from 1.3 kHz to 60 Hz, and the crackle fizzling away over 1.3 s.
  - Muting, a new run and game over cut it off.
- **Chrono Drive** (`chronoStart`, `chronoEnd`, `chronoStop`):
  - **Time warp:** the clean path fades to 6% and the warped one in over 0.35 s. The warped path is a resonant low-pass sweeping from 2.4 kHz down to 520 Hz, a tanh soft clipper and a 0.13 s echo with feedback through a 420 Hz low-pass. It's kept at about the loudness of normal play, only darker.
  - **Start (the black hole):** for 0.62 s, brown noise through a resonant low-pass opening from 160 Hz to 1.5 kHz, swelling exponentially, with a stereo panner swung by an LFO that speeds up from 2.5 to 11 Hz, so it spins round you. Under it, a low sawtooth groan bends from 110 to 46 Hz. It's cut off by the gulp: a sine sub dropping from 95 to 20 Hz and a dull low-passed thump. Then the world fades into the warp over 0.45 s under a long, deep whoosh (`whoosh()`: brown and white noise through a resonant low-pass and a band-pass sinking from 800 to 80 Hz, panning right to left), a low-passed sawtooth "vvoom" sliding from 140 to 32 Hz and a sine sub swelling from 66 to 26 Hz (`swell()`).
  - **While it runs:** a drone of two detuned 36 Hz sawtooths and a 54 Hz sine through a resonant 190 Hz low-pass, breathing at 1.1 Hz, and a wooden tick-tock (triangle at 520 and 390 Hz) every half second.
  - **The wormhole's pull** (`chronoExitRise()`, started by `game.js` 0.8 s before the end): brown noise through a resonant low-pass opening from 90 Hz to 1.6 kHz, a low-passed sawtooth climbing from 40 to 180 Hz and a band-passed shimmer rising from 1.8 to 5.2 kHz. All three swell exponentially, like a reversed cymbal, and the exit cuts them off.
  - **End:** the warp clears in 0.12 s and the sonic boom lands at once: two dull band-passed cracks 0.1 s apart (the N-wave of a real boom), a heavy low-passed brown-noise body and two long falling sub sines. Over it, `realityShimmer()` plays a bright A-major chord of sines that settles from slightly sharp, with a glassy high hiss, and a deep whoosh rushes outward from 900 Hz down to 70 Hz, sweeping across. If the ship is lost instead, the warp just fades out.
  - **Aliens hushed** (`setAlienHush()`): while it runs, the alien hum fades out, and the Scavenger's tractor and theft sounds, the Hunter's arrival alarm (its radio tones and spoken warning, cut off mid-sentence if needed), its charge whine and the bolts' fire and pop sounds are silent. They return with normal time. An alien's explosion when you shoot it down still sounds.
  - Muting, a new run, game over and closing reset it at once. Pausing suspends the context, so the effect resumes where it was.
- **Nuke:** layered low rumbles (looping noise through falling low-passes, soft attacks), a sub-bass drop, and four delayed echoes with slow uneven swells, for about four seconds.
- **Shots:** a soft falling triangle tone (760 to 210 Hz) with a short muffled puff of noise. Rapid fire uses a shorter, lighter version so 30 shots a second don't whine.
- **Title music:** an original looping track synthesised in code: 132 BPM, eight bars in E Phrygian/minor, about 14.5 seconds per loop.
  - **Parts:** kick, snare and hi-hats from tones and filtered noise; a pulsing 16th-note sawtooth bass through a resonant lowpass; a square-wave arpeggio through a slowly sweeping filter; a theremin-style sine lead that glides between notes with vibrato; and an "alien warble" sweep every four bars. The first two bars play bass and hats only, as an intro.
  - **Scheduling:** notes are queued 0.3 s ahead of the audio clock from the animation loop (`audio.musicTick()`), so it uses no timers. If the loop stalls, it skips ahead instead of playing a burst of late notes.
  - **Routing:** it goes through its own gain node into the master gain, so **Mute** silences it too. Turning the music on with the title button also unmutes.
  - **When it plays:** it starts on the first page interaction while the title screen is showing (a capture-phase `pointerdown`/`keydown` listener that ignores **Play**), fades over 0.8 s when a run starts, keeps playing while the Rules & guide panel is open, and stops with the context when the tab is hidden or the page is left.
- **Pausing and leaving:** pausing or hiding the tab suspends the context. Leaving the page (`pagehide`) or calling `destroy()` closes it.
- **Mute:** sets the output gain (`out`) to 0 and is saved.

### 4.5 Input

- **Keyboard:** handled on the game root, so keys are captured only while focus is inside the game.
  - `preventDefault` is called only for game keys during play, so the rest of the page scrolls normally.
  - `KeyboardEvent.code` is used, with `key` as a fallback.
- **Touch:** the touch buttons use Pointer Events with `setPointerCapture`, tracked **per pointer ID**, so several fingers can hold different buttons at once.
  - Held inputs are released on `pointerup`, `pointercancel` and lost capture.
- **Clearing inputs:** all held inputs are cleared on pause, window blur, tab hide and focus leaving the game.
- **Overlay safety:**
  - Auto-repeat keypresses are ignored on the overlays.
  - Play/Play again ignores activation for 450 ms after the overlay opens, so a held Space meant as Fire can't instantly restart a run.
- **Touch mode** is switched on by `(pointer: coarse)` or by the first touch.

### 4.6 Layout and responsiveness

- **Arena size:** the arena keeps a 4:3 aspect ratio, and the cockpit view under it shares its width at 20:3. Their shared width is `min(100%, (100svh − chrome − 10px) × 10/9)`: the arena (0.75 × width), the cockpit view (0.15 × width) and the 10px gap between them fill the height the arena alone used to. So on most screens the arena, the cockpit view and the controls fit in one viewport. The chrome is the score bar (its measured height, `--sd-hud-h`, set by `resize()` in `game.js`, so a score bar that wraps onto two rows is allowed for), the touch controls (when they sit below) and 24px; the site header isn't counted, since on this page it isn't sticky and scrolls away.
- **Score bar beside the arena:** on wide, short windows (at least 3:2 and 1000px wide, without touch controls or full view), the score bar becomes a 188px column to the left of the arena: the stats in pairs, then the streak and the ship power across it, then Nuke, Missile, Ray and Pause in a 2 × 2 grid, then the **Keys** reminder (`.sd-keymap` in `template.js`, keys on the left, action on the right; hidden in every other layout, and on windows under 680px tall where it wouldn't fit). It stays in view as the page scrolls. The arena then uses the window's whole height: `(100svh − 34px) × 10/9`. Narrower windows keep the bar on top, tightened below 1150px so it stays on one row down to about 1000px. The page is up to 1440px wide, so on a big screen the arena grows with the window's height. Pressing **Play** scrolls the game to the top of the window when any of it is cut off (`bringIntoView()`).
- **Page width:** the page's heading, intro and credits line up with the game. With the score bar on top, they and the bar are never narrower than 1000px.
- **Touch layouts:**
  - Portrait puts the arena on top and a single row of controls below: Left, Right | Pause/Nuke | Thrust, Fire.
  - Short landscape screens put the controls in columns either side of the arena.
- **Full view** (`.sd-full` on the game's root):
  - The root becomes a fixed layer over the whole viewport, and page scrolling is locked.
  - Where the Fullscreen API is available (standard or `webkit` prefixed), the root also asks for full screen.
  - The play area becomes a size container. The shared width then comes from the height actually left under the score bar, `min(100%, (100cqh − controls − 10px) × 10/9)`, with a `vh` fallback.
  - In the portrait touch layout, the control row's height is measured rather than estimated, so the arena never runs under the score bar and the cockpit never runs under the arena.
  - The page copy of the title top 10 is hidden, and the in-arena one is used at every size.
- **Overlay text:** overlays use container queries to shorten their text in small arenas.
- **Scrolling:** when a run starts, the game block scrolls into view if any of it is cut off.

### 4.7 Page lifecycle

- **Listeners:** every listener, including those on `window`, `document` and media queries, is registered with one `AbortController` signal, so `destroy()` removes them all in one call.
- **Hidden tab:** a hidden tab (`visibilitychange`) pauses the run, suspends audio and cancels the rAF loop. Coming back shows the Paused screen and waits for Resume.
- **Leaving the page:**
  - `pagehide` pauses the run, saves the best score, stops the loop and closes audio.
  - If the browser restores the page from the back/forward cache (`pageshow` with `persisted`), it comes back paused.
- **No timers:** gameplay has no `setTimeout`/`setInterval`, since all game timing lives in the simulation state. The only timeouts are cosmetic: a 30 ms delay that re-triggers screen-reader announcements, and the 0.9 s that removes the repair meter's glow class. `destroy()` clears the latter.

### 4.8 Accessibility

- **Buttons and focus:** menus and overlays use real `<button>` elements with a visible focus outline, and focus moves to the main button when an overlay opens.
- **Announcements:** a polite `aria-live` region announces wave changes, lives lost and gained, alien and buoy events, nukes and the final score.
- **Reduced motion:** `prefers-reduced-motion` makes these changes:
  - turns off starfield parallax and twinkle, screen shake and smooth scrolling,
  - cuts exhaust, trails and debris to 30%,
  - softens the nuke flash and holds its flames' flicker still,
  - holds the backdrop body still: no drift, pulsar beams, orbiting clumps or breathing corona, and the cube's lights stay steady,
  - keeps score popups from floating,
  - holds steady the decorative pulses and sway (alien ship spin, lights and shimmer, buoy beacon and sway, diamond glint, shield-pickup bob), the thruster flicker and the shield crackle,
  - stills the cockpit view's look-around on the title screen, its star twinkle, its shake and its "Signal lost" static.

  The repair meter jumps straight to its new length and its glow is cut to an instant change.

  The invulnerability pulse stays, because it's a gameplay signal.
- **Cockpit view:** it repeats what the arena shows, so it's hidden from screen readers (`aria-hidden`) and isn't focusable.
- **No fast flashing:** blinking effects stay at or below 3 Hz. The shield shows its remaining time with a draining ring rather than flashing.

### 4.9 Storage

- **Keys:** `shardDrift.best`, `shardDrift.muted` and `shardDrift.titleMusic`. For the leaderboard: `shardDrift.playerId` (random ID), `shardDrift.pilotName` (your pilot name, for highlighting your row) and `shardDrift.boardPending` (a score waiting to be sent).
- **Fallback:** a small wrapper probes `localStorage` once and falls back to an in-memory store when it's blocked or throws.

### 4.10 Running and checking locally

There's no build. Serve the **repository root**, because the page uses absolute paths such as `/games/shard-drift/sim.js`. Opening `index.html` straight from disk (`file://`) won't work: browsers only load ES modules over HTTP.

```sh
python3 -m http.server 8000
# open http://localhost:8000/games/shard-drift/
```

- **No test suite in the repo:** the repo has no test framework. During development the rules were checked with throwaway scripts kept outside the repo:
  - Node scripts that load `sim.js` directly,
  - headless Chrome driven by `puppeteer-core`.
- **Quick check:** because `sim.js` is pure, you can exercise it from Node, for example:

```sh
node -e "
const S = require('./games/shard-drift/sim.js');
const run = S.createRun({ seed: 1 });
S.advance(run, { left: false, right: false, thrust: true, fire: true }, 0.1);
console.log(run.wave, run.rocks.length, run.shots.length, run.score);
"
```

### 4.11 Extending the game

- **Retune gameplay:** edit `TUNING` in `sim.js`. Visual-only constants are in `FX` and `COLORS` in `config.js`.
- **Rock types (materials):** each one's gameplay is in `TUNING.rocks.materials` in `sim.js`, and its look is in `MATERIALS` and `SURFACES` in `config.js`. Any field a type leaves out comes from `TUNING.rocks.materialDefaults`. `Sim.materialDef(name)` returns a type's full settings.

  | Field | Default | What it does |
  |---|---|---|
  | `weight` | 1 | relative chance in the draw for a wave's large rocks |
  | `fromWave` | 1 | first wave the type can be drawn in |
  | `hits` | 1 | shots needed to break a rock (and each of its fragments) |
  | `pointsScale` | 1 | multiplies the size's base points (before the streak) |
  | `repairScale` | 1 | multiplies the repair-meter units a kill earns (diamond 1.5) |
  | `speedScale` | 1 | multiplies the drift speed, fragments included |
  | `spinScale` | 1 | multiplies the spin |
  | `splitCount` | 2 | fragments a large or medium rock breaks into |
  | `ricochet` | false | shots hit it, then glance off the struck face and fly on for the rest of their range (diamond true) |
  | `cloud` | false | a hit on it leaves a radioactive cloud (uranium true) |
  | `cloudProof` | false | unharmed by radioactive clouds (diamond true) |

  - **Give a type a new quality:** add the field to `materialDefaults` with a value that changes nothing, read it through `materialDef()` where the rule lives, then set it on the types that differ.
  - **Add a type:** add an entry to `TUNING.rocks.materials`, a palette to `MATERIALS` and a surface to `SURFACES`. Optionally add a sound branch in `impact` in `audio.js`.
- **Alien behaviours:** `updateAlien()` hands each alien to its behaviour: the flyby path, or `updateStalker()` for `'stalk'`. A new behaviour is a new value of `behavior` plus a branch there. Bolts live in `state.bolts`, apart from the alien, so a bolt keeps flying after its alien is gone. The bolt's painter is `paintBolt()` in `aliens.js`.
- **Alien ship types:** each one's gameplay is in `TUNING.alien.types` in `sim.js`, and its look (painter, colours, display name) is in `ALIEN_LOOKS` in `aliens.js`. Any field a type leaves out comes from `TUNING.alien.typeDefaults`. `Sim.alienDef(name)` returns a type's full settings. A spawned alien carries its own `type`, `radius`, `hitRadius`, `points` and `repairScale`, and the rest of the game reads those from the alien rather than from `TUNING`.

  | Field | Default | What it does |
  |---|---|---|
  | `weight` | 1 | relative chance in the draw for a flyby |
  | `fromWave` | 1 | first wave the type can appear in (flybys themselves start at `alien.fromWave`, 2) |
  | `points` | 1000 | flat bonus for shooting it down |
  | `repairScale` | 1 | multiplies `repair.alienUnits` (25) when shot down |
  | `radius` / `hitRadius` | 17 / 14 | drawn size and collision radius |
  | `speedScale` | 1 | multiplies the drawn speed |
  | `dwell` | 2 | flies the same path this many times slower, so it stays on screen that many times longer (1 = the original flyby pace) |
  | `weaveAmplitude` | 0.75 | radians either side of its course |
  | `weaveFrequency` / `courseDrift` | 1.7 / 0.08 | weave and course bend in rad/s, at dwell 1 |
  | `maxLifetime` | 25 | safety-net lifetime in seconds at dwell 1 (a stalker withdraws instead of vanishing) |
  | `behavior` | `'flyby'` | how it moves and fights: `'flyby'` weaves across once; `'stalk'` hunts the ship and fires bolts, using `TUNING.alien.stalk` and `TUNING.alien.bolt` (the Hunter: `{ behavior: 'stalk', dwell: 1, maxLifetime: 45 }`); `'scavenge'` steals loot, using `TUNING.alien.scavenge` (the Scavenger), changes target when it can't reach one in time, leaves once it has given up on all of it, and flies by when none was ever in reach |

  - **Give a type a new quality:** add the field to `typeDefaults` with a value that changes nothing, copy it onto the alien in `spawnAlien()` (or read it through `alienDef(a.type)`), use it where the rule lives, then set it on the types that differ.
  - **Add a type:** add an entry to `TUNING.alien.types` and a matching entry with a painter to `ALIEN_LOOKS`.
- **Ship powers:** a design gets a power by adding an entry under `TUNING.power.designs` in `sim.js`, keyed by its id in `ships.js`: `{ id, name, duration, … }`. The meter, the charge (start, passive rate, ready event, empty on use, nothing while it runs), the `Q` key, the HUD, the cockpit gauge, the touch button and the spoken "<name> ready." are shared and work for it at once. Then:
  1. Add its own charge rules as a branch in `chargePower()` (and `powerOnKill()` for kills, `powerOnAbsorb()` for the shield), calling `addCharge(state, amount, reason, x, y)`. Give each `reason` a popup word in `POWER_GAINS` in `game.js` (and list kill rewards in `KILL_GAINS`). Its colour goes in `POWER_COLORS`, and a voice line other than "<name> ready." in `POWER_VOICE`.
  2. Make the effect: read `state.power.active > 0` where the rule lives (as `worldScale()` does for Chrono Drive).
  3. Handle its `powerStart` and `powerEnd` in `handleEvents()` for its look and sound.
- **Add a backdrop body:** add a factory to `FACTORIES` in `sky.js` that returns `{ kind, R, bounds, job }`, plus optional `under`, `occlude` and `live`. Then add its name to `SKY_KINDS`.
- **Add a new mechanic:**
  1. Implement the rule in `sim.js` and push an event for anything the player should see or hear.
  2. Handle that event in `handleEvents` in `game.js`.
  3. If it needs drawing, add a draw function to `render()`.
  4. Keep all randomness that affects gameplay on `state.rng`.
- **Add a module:** create the file next to the others, `import` it where it's needed, and add a line for it to the import map in `index.html`. Without that line it still loads, but without the version stamp.
- **Publishing a change:** change the `?v=` value in the import map in `index.html`, replacing it on every line at once, and in the four-line import map in `about/index.html` too. The modules must always come from the same version, and the stamp stops a browser from pairing a freshly downloaded file with a cached old one.

---

## 5. Tuning reference

The key values from `TUNING` in `sim.js`. Distances are in arena units (960 × 720), times in seconds.

| Area | Setting | Value |
|---|---|---|
| Simulation | step | 1/120 s (max frame delta 0.1 s) |
| Ship | turn speed / thrust / drag / max speed | 4.4 rad/s / 430 u/s² / 0.55 per s / 430 u/s |
| Ship | hit radius | 13 |
| Shots | max rate / speed / life | 6 per s, one per press / 640 u/s + ship velocity / 1.0 s |
| Rocks | radius (large / medium / small) | 46 / 26 / 14 |
| Rocks | base drift speed (u/s) | 30–56 / 50–90 / 78–132 |
| Rocks | points | 30 / 75 / 150 |
| Materials | weights (stone / iron / copper / diamond) | 1 / 1 / 1 / 0.35 |
| Waves | guaranteed diamonds per wave (`minDiamonds`) | 1 |
| Materials | diamond hits / points scale | 2 / ×1.5 |
| Cloud | radius / life (`TUNING.cloud`) | 30 / 2 s |
| Proximity | yellow gap / red gap / collision time (`TUNING.proximity`) | 150 / 60 / 1.0 s |
| Waves | rocks | 4 + 1 per wave, max 9 |
| Waves | speed scaling | +7% per wave, cap ×1.6 |
| Waves | spawn clearance / clear delay | 260 (+ rock radius) / 2.0 s |
| Lives | start / respawn delay / invulnerability | 3 / 1.2 s / 1.5 s |
| Lives | respawn safe radius | 130 |
| Repair | units per scored rock (large / medium / small) | 3 / 2 / 1, × streak, × 1.5 for diamond |
| Repair | units per alien shot down | 25 |
| Repair | first meter / growth per life earned | 200 / ×1.25 |
| Repair | lost on losing a life | 50% |
| Repair | lives cap / bonus for a full meter at the cap | 5 / 2,000 (flat) |
| Streak | window / step / max | 2.0 s / +1 / ×3 |
| Alien | from wave / first delay / repeat delay | 2 / 6–14 s / 12–24 s |
| Alien | types | architect, hunter, specter, saboteur, scavenger (equal weight) |
| Scavenger | speed / flee speed / beam range / pull speed / capture distance | 140 / 150 u/s / 68 / 70 u/s / 18 |
| Scavenger | time allowed for the beam when judging if loot is reachable in time (`beamTime`); also judged against its own time left | 1.2 s |
| Scavenger | stolen buoy: minimum time left when dropped / spacing of the two drops | 8 s / 16 either side |

| Alien | speed / dwell / hit radius / points | small-rock range × wave scale ÷ dwell / 2 / 14 / 1,000 (flat) |
| Alien | weave amplitude / frequency | 0.75 rad / 1.7 rad/s ÷ dwell |
| Alien | max lifetime | 25 s × dwell |
| Hunter | speed sneaking / running / leaving | 95 / 170 / 150 u/s (× wave scale) |
| Hunter | fire range / keep-away / ambush point / sight cone | 400 / 120 / 192 behind your tail / ±0.42 rad |
| Hunter | charge / first-shot delay / cooldown / shots | 0.35 s / 1.2 s / 1.6 s / 2 |
| Hunter bolt | speed / radius / life | 210 u/s / 4 / 3 s |
| Saboteur mines (`alien.mines`) | per pass / first drop / spacing / edge margin | 5 / after 60 u / every 120 u / 60 u inside |
| Saboteur mines | arming / wake radius / red warning / max live | 1 s / 100 u / 0.35 s / 12 |
| Saboteur mines | pull acceleration / top speed / hit radius | 900 u/s² / 520 u/s / 8 |
| Saboteur mines | beat asleep / awake / lamp flash | 1 s / 0.2 s / 0.15 s |
| Buoy | lifetime / warning | 20 s / last 5 s |
| Buoy | pickup distance | ship hit radius + 13 |
| Buoy | kinds (weights) | nuke 1 / rapid fire 1 / missiles 1 / death ray 1 |
| Pickup points | buoy collected in time / shield or halo pickup (`pickupPoints`) | 2,000 / 1,000 (flat, every pickup) |
| Missiles | per pickup | 2 |
| Missiles | air push distance / time | 76 (two ship lengths) / 0.45 s |
| Missiles | boost start speed / top speed / acceleration | 140 / 560 / 1,300 per s² |
| Missiles | turn rate / lifetime / hit radius | 5.5 rad/s (doubled within 160 of the target) / 5 s / 5 |
| Ship power | start of a run / passive charge | 50% / 0.5% per second while the ship flies (the Corsair 1%: `charge.passiveRate` in a design overrides `power.passiveRate`) |
| Chrono Drive | duration / world speed | 10 s / 25% |
| Chrono Drive | fast flight | +0.5%/s above 65% of top speed |
| Chrono Drive | near miss / extremely close | +6% within a 36-unit gap / +12% within 8, at 60% of top speed or faster; scored once the gap opens past 44 |
| Chrono Drive | between two rocks | +10%: rocks within 70 of the hull and at most 80 apart; once per pair every 2 s |
| Chrono Drive | top-speed kill | +3% at 92% of top speed or faster |
| Sentinels | duration / count / spread | 8 s (ends early when both are out of rounds) / 2 / 64 units to each side of the ship |
| Sentinels | rounds / interval / deploy | 10 each / 0.4 s / 0.45 s before the first round |
| Sentinels | range / turn rate / on-aim tolerance | 520 units (sentinel centre to target edge) / 7 rad/s / 0.06 rad |
| Sentinels | charge | +4% per 5 gun hits in a row (rapid-fire shots left out) / +2% gun kill 320+ units away / +10% alien shot down |
| Phantom Shift | duration / targets / exit grace | 3 s of stopped time / the 10 nearest (rocks and the alien), nearest first, then clockwise / 0.6 s invulnerable |
| Phantom Shift | specter timing | sets out at 0.25 s, back 0.3 s before the end, one steady speed |
| Phantom Shift | charge | passive 1%/s / buoy +20% (+10% more under 3 s left) / shield +12% / halo +12% |
| Energy shards (`power.shards`) | enabled / charge / drop chance | true (every ship) / +3% / large 35%, medium 25%, small 15% of rocks destroyed for points |
| Energy shards | life / pickup | 7 s / within 12 of the ship's hit radius |
| Gravity Crush | compression / reach / targets | 1 s / 200 units (ship centre to target edge) / 10 held at most, nearest first; late arrivals caught too |
| Gravity Crush | the ring / gathering / swirl | target edge 10 units outside the hull (`ship.radius`) / 0.7 s / 1.2 rad/s |
| Gravity Crush | fling | 380 u/s outwards, fading back to the rock's own speed at a rate of 1.4 per second |
| Gravity Crush | kills | +3% within 100 units / +6% within 50; halo kill +5% instead |
| Gravity Crush | shield / crowd | +15% per absorbed hit / +1%/s with 4+ rocks within 150 |
| Death ray | per pickup / most held | 1 / 2 |
| Death ray | charge / beam time | 0.75 s / 0.8 s |
| Death ray | beam half-width / starts ahead of the ship's centre / hits per rock | 9 / 22 / 2 |
| Rapid fire | duration / fire-rate multiplier | 10 s / ×5 (30 shots per s) |
| Blast | radius / growth time | 92 (large rock diameter) / 0.4 s |
| Shield | dropped by | first break of each large diamond |
| Shield | pickup distance / grace after absorbing | ship hit radius + 13 / 0.75 s |
| Shield | pickup kinds (weights) | electric 1 / kinetic halo 1 |
| Halo | diamonds / orbit radius / period | 3 / 36 / 2 s per revolution |
| Halo | diamond hit radius | 6 |
