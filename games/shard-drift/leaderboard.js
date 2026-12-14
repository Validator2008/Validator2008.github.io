/*
 * Shard Drift — global leaderboard client (Supabase).
 *
 * Talks to Supabase's REST API with plain fetch: no SDK, no CDN. It uses the
 * project's publishable key, which is designed to be public. What that key
 * may do is fixed on the server (see supabase/leaderboard.sql):
 *   - read display_name, score and updated_at;
 *   - call submit_score(player_id, score).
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
          throw new Error(msg);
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

  // Records a finished run. Resolves to { name, best, place }.
  function submit(playerId, score) {
    return request('/rest/v1/rpc/submit_score', {
      method: 'POST',
      body: { p_player_id: playerId, p_score: Math.max(0, Math.floor(score) || 0) }
    }).then(function (rows) {
      var r = Array.isArray(rows) ? rows[0] : rows;
      if (!r || !r.pilot) throw new Error('unexpected response');
      return { name: String(r.pilot), best: Number(r.best) || 0, place: Number(r.place) || 0 };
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

  return { top: top, submit: submit, newPlayerId: newPlayerId, isPlayerId: isPlayerId, config: CONFIG };
});
