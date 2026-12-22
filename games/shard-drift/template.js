/*
 * Shard Drift — the game's markup: score bar, arena, cockpit view, overlays,
 * touch controls and the two drop-down panels (rules, leaderboard).
 */
import { W } from './config.js';

// ── DOM template ─────────────────────────────────────────────────────────
export const TEMPLATE =
  '<div class="sd-hud" role="group" aria-label="Game status">' +
    '<div class="sd-stat"><span class="sd-label">Score</span><span class="sd-val" data-hud="score">0</span></div>' +
    '<div class="sd-stat"><span class="sd-label">Best</span><span class="sd-val" data-hud="best">0</span></div>' +
    '<div class="sd-stat"><span class="sd-label">Wave</span><span class="sd-val" data-hud="wave">–</span></div>' +
    '<div class="sd-stat sd-lives-stat"><span class="sd-label">Lives</span><span class="sd-val sd-lives" data-hud="lives" aria-label="3 lives">3</span>' +
      '<span class="sd-repair-bar" title="Repair meter: fills with kills, a full meter gives an extra life"><span data-hud="repair-bar"></span></span>' +
    '</div>' +
    '<div class="sd-stat sd-streak" data-hud="streak-wrap" aria-hidden="true">' +
      '<span class="sd-label">Streak</span><span class="sd-val" data-hud="streak">×1</span>' +
      '<span class="sd-streak-bar"><span data-hud="streak-bar"></span></span>' +
    '</div>' +
    '<div class="sd-stat sd-shield-stat"><span class="sd-label">Shield</span><span class="sd-val" data-hud="shield">–</span></div>' +
    '<div class="sd-stat sd-halo-stat"><span class="sd-label">Halo</span><span class="sd-val" data-hud="halo">–</span></div>' +
    '<div class="sd-stat sd-rapid-stat"><span class="sd-label">Rapid</span><span class="sd-val" data-hud="rapid">–</span></div>' +
    '<div class="sd-stat sd-nukes"><span class="sd-label">Nukes</span><span class="sd-val" data-hud="nukes">0</span></div>' +
    '<button type="button" class="sd-stat sd-power-stat" data-hud="power-wrap" data-action="power" disabled hidden>' +
      '<span class="sd-label" data-hud="power-name">Power</span><span class="sd-val" data-hud="power">0%</span>' +
      '<span class="sd-power-bar"><span data-hud="power-bar"></span></span>' +
    '</button>' +
    '<div class="sd-hud-actions">' +
      '<button type="button" class="sd-btn sd-btn-small sd-nuke-btn" data-action="nuke" aria-label="Use nuke (key 1)" disabled>Nuke</button>' +
      '<button type="button" class="sd-btn sd-btn-small sd-missile-btn" data-action="missile" aria-label="Launch homing missile (key 2)" disabled>Missile</button>' +
      '<button type="button" class="sd-btn sd-btn-small sd-ray-btn" data-action="deathray" aria-label="Fire death ray (key 3)" disabled>Ray</button>' +
      '<button type="button" class="sd-btn sd-btn-small sd-pause-btn" data-action="pause" aria-label="Pause">Pause</button>' +
    '</div>' +
    // A key reminder, shown only when the score bar is the column beside
    // the arena (index.html); the start screen has the full list.
    '<div class="sd-keymap" aria-hidden="true">' +
      '<span class="sd-label">Keys</span>' +
      '<dl class="sd-keymap-list">' +
        '<dt><kbd>←</kbd><kbd>→</kbd><span class="sd-or">/</span><kbd>A</kbd><kbd>D</kbd></dt><dd>Rotate</dd>' +
        '<dt><kbd>↑</kbd><span class="sd-or">/</span><kbd>W</kbd></dt><dd>Thrust</dd>' +
        '<dt><kbd>Space</kbd></dt><dd>Fire</dd>' +
        '<dt><kbd>1</kbd></dt><dd>Nuke</dd>' +
        '<dt><kbd>2</kbd></dt><dd>Missile</dd>' +
        '<dt><kbd>3</kbd></dt><dd>Death ray</dd>' +
        '<dt><kbd>Q</kbd></dt><dd>Ship power</dd>' +
        '<dt><kbd>Esc</kbd></dt><dd>Pause</dd>' +
        '<dt><kbd>M</kbd></dt><dd>Sound</dd>' +
        '<dt><kbd>F</kbd></dt><dd>Full view</dd>' +
      '</dl>' +
    '</div>' +
  '</div>' +
  '<div class="sd-play">' +
    '<div class="sd-touch sd-touch-left">' +
      '<button type="button" class="sd-touch-btn" data-hold="left" tabindex="-1" aria-label="Rotate left"><span aria-hidden="true">◀</span> Left</button>' +
      '<button type="button" class="sd-touch-btn" data-hold="right" tabindex="-1" aria-label="Rotate right">Right <span aria-hidden="true">▶</span></button>' +
    '</div>' +
    '<div class="sd-arena" tabindex="0" role="application" aria-roledescription="game" ' +
      'aria-label="Shard Drift arena. Arrow keys or W A D to fly, Space to fire, Escape to pause.">' +
      '<canvas class="sd-canvas" aria-hidden="true"></canvas>' +
      '<div class="sd-focus-hint" aria-hidden="true">Click the arena to use the keyboard</div>' +
      '<button type="button" class="sd-btn sd-btn-small sd-silent-btn" data-action="silent" aria-pressed="false" title="Switch off all sounds (M)">' +
        '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M3 7.5h3l4-3.5v12l-4-3.5H3z" fill="currentColor"/>' +
        '<path class="sd-silent-on" d="M13 7.5l5 5M18 7.5l-5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/>' +
        '<path class="sd-silent-off" d="M13 7a4 4 0 0 1 0 6M15.2 5a7 7 0 0 1 0 10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none"/></svg>' +
        '<span>Silent</span></button>' +
      '<button type="button" class="sd-btn sd-btn-small sd-full-btn" data-action="fullview" aria-pressed="false">' +
        '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
        '<path class="sd-full-enter" d="M3 8V3h5M12 3h5v5M17 12v5h-5M8 17H3v-5"/>' +
        '<path class="sd-full-exit" d="M6.5 2.5v4h-4M13.5 2.5v4h4M13.5 17.5v-4h4M6.5 17.5v-4h-4"/></svg></button>' +

      '<div class="sd-overlay" data-overlay="ready" role="dialog" aria-modal="false" aria-labelledby="sd-title-ready">' +
        '<button type="button" class="sd-btn sd-btn-small sd-music-btn" data-action="music" aria-pressed="false">' +
          '<span aria-hidden="true">♪</span> <span data-text="music">Play music</span></button>' +
        '<div class="sd-title-layout">' +
          '<div class="sd-card sd-title-main">' +
            '<h2 class="sd-title" id="sd-title-ready">Shard Drift</h2>' +
            '<canvas class="sd-hero" aria-hidden="true"></canvas>' +
            '<p class="sd-picker-label" id="sd-picker-ready">Choose your ship</p>' +
            '<div class="sd-ship-picker" role="radiogroup" aria-labelledby="sd-picker-ready" data-ship-picker></div>' +
            '<div class="sd-row">' +
              '<button type="button" class="sd-btn sd-primary" data-action="play">Play</button>' +
              '<button type="button" class="sd-btn sd-rules-btn" data-action="rules" aria-haspopup="dialog" aria-expanded="false">Rules &amp; guide <span aria-hidden="true">▾</span></button>' +
            '</div>' +
          '</div>' +
          '<div class="sd-title-side">' +
            '<section class="sd-panel sd-title-controls" aria-labelledby="sd-controls-h">' +
              '<h3 class="sd-board-title" id="sd-controls-h">Controls</h3>' +
              '<div class="sd-guide">' +
                '<div><span class="sd-keys"><kbd>←</kbd><kbd>→</kbd> / <kbd>A</kbd><kbd>D</kbd></span><span class="sd-act">Rotate</span></div>' +
                '<div><span class="sd-keys"><kbd>↑</kbd> / <kbd>W</kbd></span><span class="sd-act">Thrust</span></div>' +
                '<div><span class="sd-keys"><kbd>Space</kbd></span><span class="sd-act">Fire (tap)</span></div>' +
                '<div><span class="sd-keys"><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd></span><span class="sd-act">Nuke, Missile, Ray</span></div>' +
                '<div class="sd-guide-q"><span class="sd-keys"><kbd>Q</kbd></span><span class="sd-act">Ship power <span class="sd-guide-power" data-guide-power></span></span></div>' +
                '<div><span class="sd-keys"><kbd>Esc</kbd></span><span class="sd-act">Pause</span></div>' +
              '</div>' +
              '<p class="sd-touch-note">On touch screens, use the buttons beside the arena. You can hold several at once.</p>' +
            '</section>' +
            '<section class="sd-panel sd-title-board" data-title-board aria-labelledby="sd-title-board-h" hidden>' +
              '<h3 class="sd-board-title" id="sd-title-board-h">Global top 10</h3>' +
              '<ol class="sd-board-list" data-title-board-list><li class="sd-board-empty">Loading…</li></ol>' +
              '<button type="button" class="sd-btn sd-btn-small sd-board-more" data-action="leaderboard" aria-haspopup="dialog">View top 100</button>' +
            '</section>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="sd-overlay" data-overlay="paused" role="dialog" aria-modal="false" aria-labelledby="sd-title-paused" hidden>' +
        '<div class="sd-card">' +
          '<h2 class="sd-title" id="sd-title-paused">Paused</h2>' +
          '<p class="sd-sub" data-text="pause-reason">The belt will wait for you.</p>' +
          '<div class="sd-row">' +
            '<button type="button" class="sd-btn sd-primary" data-action="resume">Resume</button>' +
            '<button type="button" class="sd-btn" data-action="mute" aria-pressed="false">Mute</button>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="sd-overlay" data-overlay="over" role="dialog" aria-modal="false" aria-labelledby="sd-title-over" hidden>' +
        '<div class="sd-card">' +
          '<h2 class="sd-title" id="sd-title-over">Run over</h2>' +
          '<p class="sd-newbest" data-text="newbest" hidden>New personal best!</p>' +
          '<dl class="sd-results">' +
            '<div><dt>Final score</dt><dd data-text="final">0</dd></div>' +
            '<div><dt>Personal best</dt><dd data-text="best">0</dd></div>' +
            '<div><dt>Reached wave</dt><dd data-text="wave">1</dd></div>' +
          '</dl>' +
          '<p class="sd-picker-label" id="sd-picker-over">Ship for the next run</p>' +
          '<div class="sd-ship-picker" role="radiogroup" aria-labelledby="sd-picker-over" data-ship-picker></div>' +
          '<button type="button" class="sd-btn sd-primary" data-action="play">Play again</button>' +
          '<section class="sd-board" data-board aria-labelledby="sd-board-title" hidden>' +
            '<h3 class="sd-board-title" id="sd-board-title">Global leaderboard</h3>' +
            '<p class="sd-board-you" data-board-you aria-live="polite"></p>' +
            '<ol class="sd-board-list" data-board-list></ol>' +
            '<button type="button" class="sd-btn sd-btn-small sd-board-more" data-action="leaderboard" aria-haspopup="dialog">View top 100</button>' +
          '</section>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="sd-cockpit" aria-hidden="true"><canvas class="sd-cockpit-canvas"></canvas></div>' +
    '<div class="sd-touch sd-touch-mid">' +
      '<button type="button" class="sd-touch-btn sd-touch-pause" data-action="pause" aria-label="Pause">Pause</button>' +
      '<button type="button" class="sd-touch-btn sd-touch-nuke" data-action="nuke" aria-label="Use nuke" disabled>Nuke</button>' +
      '<button type="button" class="sd-touch-btn sd-touch-missile" data-action="missile" aria-label="Launch homing missile" disabled>Missile</button>' +
      '<button type="button" class="sd-touch-btn sd-touch-ray" data-action="deathray" aria-label="Fire death ray" disabled>Ray</button>' +
    '</div>' +
  '<div class="sd-touch sd-touch-right">' +
      '<button type="button" class="sd-touch-btn sd-touch-power" data-action="power" aria-label="Use ship power" disabled hidden>Power</button>' +
      '<button type="button" class="sd-touch-btn" data-hold="thrust" tabindex="-1" aria-label="Thrust">Thrust</button>' +
      '<button type="button" class="sd-touch-btn sd-fire" data-hold="fire" tabindex="-1" aria-label="Fire">Fire</button>' +
    '</div>' +
  '</div>' +
  '<section class="sd-panel sd-title-board sd-title-board-page" data-title-board aria-labelledby="sd-title-board-h2" hidden>' +
    '<h3 class="sd-board-title" id="sd-title-board-h2">Global top 10</h3>' +
    '<ol class="sd-board-list" data-title-board-list><li class="sd-board-empty">Loading…</li></ol>' +
    '<button type="button" class="sd-btn sd-btn-small sd-board-more" data-action="leaderboard" aria-haspopup="dialog">View top 100</button>' +
  '</section>' +
  '<p class="sd-visually-hidden" aria-live="polite" data-live></p>' +
  '<dialog class="sd-doc" aria-labelledby="sd-doc-title">' +
    '<div class="sd-doc-head">' +
      '<h2 class="sd-doc-title" id="sd-doc-title">Rules &amp; guide</h2>' +
      '<button type="button" class="sd-btn sd-btn-small" data-action="rules-close" aria-label="Close rules">Close</button>' +
    '</div>' +
    '<div class="sd-doc-body" tabindex="0" data-doc-body><p class="sd-doc-status">Loading…</p></div>' +
  '</dialog>' +
  '<dialog class="sd-doc sd-lb-doc" aria-labelledby="sd-lb-title">' +
    '<div class="sd-doc-head">' +
      '<h2 class="sd-doc-title" id="sd-lb-title">Global leaderboard · top 100</h2>' +
      '<button type="button" class="sd-btn sd-btn-small" data-action="leaderboard-close" aria-label="Close leaderboard">Close</button>' +
    '</div>' +
    '<div class="sd-doc-body" tabindex="0" data-lb-body>' +
      '<p class="sd-board-you" data-lb-you aria-live="polite"></p>' +
      '<ol class="sd-board-list sd-board-full" data-lb-list></ol>' +
    '</div>' +
  '</dialog>';
