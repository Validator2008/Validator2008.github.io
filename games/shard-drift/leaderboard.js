/*
 * Shard Drift — global leaderboard client (Supabase).
 *
 * Talks to Supabase's REST API with plain fetch: no SDK, no CDN. It uses the
 * project's publishable key, which is designed to be public. What that key
 * may do is fixed on the server (see supabase/leaderboard.sql):
 *   - read display_name, score and updated_at;
 *   - call start_run(player_id) when a run starts, for its ticket;
 *   - call submit_score(player_id, run_id, score, stats) when it ends: the
 *     server refuses a used or unknown ticket, a score too high for the
 *     time since the ticket was issued, and one that doesn't match what
 *     it's made of (stats, see runStats());
 *   - call set_pilot_name(player_id, name) to rename its own row.
 *
 * Every call has a timeout and rejects on any failure, so the game can carry
 * on without the board.
 *
 * Exposes window.ShardDriftLeaderboard (and module.exports under Node).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ShardDriftLeaderboard = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CONFIG = {
    url: 'https://xqmghkrqascpfgcsrazd.supabase.co',
    key: 'sb_publishable_Wa9Sgs8ARWdpQCiIvcLxzg_d1BCqmFT',
    table: 'global_leaderboard',
    timeoutMs: 8000
  };

  function request(path, options) {
    if (typeof fetch !== 'function') return Promise.reject(new Error('fetch unavailable'));
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, CONFIG.timeoutMs) : null;
    var headers = { apikey: CONFIG.key, Accept: 'application/json' };
    if (options && options.body) headers['Content-Type'] = 'application/json';
    return fetch(CONFIG.url + path, {
      method: (options && options.method) || 'GET',
      headers: headers,
      body: options && options.body ? JSON.stringify(options.body) : undefined,
      signal: ctrl ? ctrl.signal : undefined,
      cache: 'no-store'
    }).then(function (res) {
      if (timer) clearTimeout(timer);
      return res.json().catch(function () { return null; }).then(function (data) {
        if (!res.ok) {
          var msg = data && (data.message || data.error) ? (data.message || data.error) : 'HTTP ' + res.status;
          var err = new Error(msg);
          err.status = res.status; // the server answered (unlike a network failure)
          throw err;
        }
        return data;
      });
    }, function (err) {
      if (timer) clearTimeout(timer);
      throw err;
    });
  }

  // Top of the board: [{ name, score, updatedAt }], best first. Ties go to
  // whoever reached the score first.
  function top(limit) {
    var n = Math.max(1, Math.min(100, limit || 10));
    return request('/rest/v1/' + CONFIG.table +
      '?select=display_name,score,updated_at&order=score.desc,updated_at.asc&limit=' + n)
      .then(function (rows) {
        if (!Array.isArray(rows)) throw new Error('unexpected response');
        return rows.map(function (r) {
          return { name: String(r.display_name || 'Unknown pilot'), score: Number(r.score) || 0, updatedAt: r.updated_at };
        });
      });
  }

  // Starts a run on the server. Resolves to the run's ticket (a UUID), which
  // its score must be sent with.
  function startRun(playerId) {
    return request('/rest/v1/rpc/start_run', {
      method: 'POST',
      body: { p_player_id: playerId }
    }).then(function (id) {
      if (!isPlayerId(id)) throw new Error('unexpected response');
      return id;
    });
  }

  // What a run's score is made of, in the form the server checks
  // (run_consistent in supabase/leaderboard.sql). run: the sim's run state.
  function runStats(run) {
    var st = run.stats, n = function (x) { return Math.max(0, Math.floor(x) || 0); };
    return {
      wave: n(run.wave),
      large: n(st.rocks.large), medium: n(st.rocks.medium), small: n(st.rocks.small),
      diamond_large: n(st.diamonds.large), diamond_medium: n(st.diamonds.medium), diamond_small: n(st.diamonds.small),
      aliens: n(st.aliens), buoys: n(st.buoys), pickups: n(st.pickups), bonuses: n(st.bonuses)
    };
  }

  // Records a finished run with its ticket and stats (runStats()).
  // Resolves to { name, best, place }. Rejects with err.retry true when
  // it's worth sending again later (network down, server error), false
  // when the server refused it (ticket used, expired or unknown, a score
  // over the cap or one its stats don't add up to: the server then answers
  // with no row).
  function submit(playerId, runId, score, stats) {
    return request('/rest/v1/rpc/submit_score', {
      method: 'POST',
      body: { p_player_id: playerId, p_run_id: runId, p_score: Math.max(0, Math.floor(score) || 0), p_stats: stats || null }
    }).catch(function (err) {
      err.retry = !err.status || err.status >= 500;
      throw err;
    }).then(function (rows) {
      var r = Array.isArray(rows) ? rows[0] : rows;
      if (Array.isArray(rows) && !rows.length) {
        var refused = new Error('score refused');
        refused.retry = false;
        throw refused;
      }
      if (!r || !r.pilot) throw new Error('unexpected response');
      return { name: String(r.pilot), best: Number(r.best) || 0, place: Number(r.place) || 0 };
    });
  }

  // Pilot names chosen by the player: letters of any script (with their
  // combining marks) and digits, single spaces between words, 1-20
  // characters. Returns the tidied name, or null if it isn't allowed. The
  // server applies the same rule (clean_pilot_name in leaderboard.sql).
  var NAME_MAX = 20;
  var NAME_RE = /^[\p{L}\p{M}\p{Nd}\u200C\u200D]+(?: [\p{L}\p{M}\p{Nd}\u200C\u200D]+)*$/u;
  function cleanName(name) {
    var v = String(name == null ? '' : name);
    if (v.normalize) v = v.normalize('NFC');
    v = v.replace(/^ +| +$/g, '').replace(/ {2,}/g, ' ');
    var n = Array.from(v).length;
    if (n < 1 || n > NAME_MAX) return null;
    return NAME_RE.test(v) ? v : null;
  }

  // Replaces the player's pilot name. Resolves to the saved name; rejects
  // with err.reason 'taken', 'invalid', 'unknown' or 'network'.
  function rename(playerId, name) {
    var clean = cleanName(name);
    if (!clean) {
      var bad = new Error('invalid name');
      bad.reason = 'invalid';
      return Promise.reject(bad);
    }
    return request('/rest/v1/rpc/set_pilot_name', {
      method: 'POST',
      body: { p_player_id: playerId, p_name: clean }
    }).then(function (rows) {
      var r = Array.isArray(rows) ? rows[0] : rows;
      if (!r || !r.pilot) throw new Error('unexpected response');
      return String(r.pilot);
    }, function (err) {
      var m = String(err && err.message || '');
      err.reason = /name taken/.test(m) ? 'taken' : /invalid name/.test(m) ? 'invalid'
        : /unknown player/.test(m) ? 'unknown' : 'network';
      throw err;
    });
  }

  // A random v4 UUID for a new player (kept in the browser; it identifies
  // the player's row and is never shown).
  function newPlayerId() {
    var c = typeof crypto !== 'undefined' ? crypto : null;
    if (c && typeof c.randomUUID === 'function') return c.randomUUID();
    var b = new Uint8Array(16);
    if (c && typeof c.getRandomValues === 'function') c.getRandomValues(b);
    else for (var i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    var h = Array.prototype.map.call(b, function (x) { return (x + 0x100).toString(16).slice(1); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  function isPlayerId(s) {
    return typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
  }

  return {
    top: top, startRun: startRun, submit: submit, runStats: runStats, rename: rename, cleanName: cleanName, nameMax: NAME_MAX,
    newPlayerId: newPlayerId, isPlayerId: isPlayerId, config: CONFIG
  };
});
