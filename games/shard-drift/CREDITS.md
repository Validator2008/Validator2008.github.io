# Shard Drift — credits and notes

Route: `/games/shard-drift/` (linked from the Utils menu on every page).

## Assets and attribution

- **Artwork:** original. The ship, rocks, projectiles, starfield and effects are drawn procedurally with Canvas 2D in `game.js`.
- **Sound:** original. Every effect, and the title music, is synthesised at runtime with the Web Audio API in `game.js`. The title theme is an original composition written for the game, not based on any existing piece.
- **Fonts:** Space Grotesk, Inter and JetBrains Mono, from Google Fonts (SIL Open Font License), which the rest of the site already uses.
- **Dependencies:** none. The game uses vanilla Canvas 2D, the same approach as `/tetris.html`.

Gameplay reference: the rotate/thrust/shoot/wraparound genre established by *Asteroids* (1979). The name, ship, art, sound, scoring and interface are Shard Drift's own.

## Files

- `sim.js`: pure simulation with a fixed 1/120 s step. **All gameplay tuning is in `TUNING` at the top.**
- `game.js`: rendering, audio, input, overlays and page lifecycle. Visual-only tuning is in `FX`.
- `markdown.js`: a small Markdown renderer that shows `README.md` in the start screen's Rules & guide panel.
- `index.html`: the page, which keeps the site header and nav.

Local storage keys: `shardDrift.best`, `shardDrift.muted`, `shardDrift.titleMusic`. The game falls back to in-memory storage if local storage is unavailable.
