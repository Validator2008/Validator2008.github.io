/*
 * Shard Drift — localStorage wrapper that survives storage being blocked
 * (private mode, disabled cookies): it falls back to an in-memory store.
 */
// ── Storage (survives being unavailable, e.g. blocked or private mode) ──
export const storage = (function () {
  var memory = {};
  var ls = null;
  try {
    ls = window.localStorage;
    var probe = '__sd_probe__';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
  } catch (e) { ls = null; }
  return {
    get: function (k) {
      try { if (ls) return ls.getItem(k); } catch (e) { /* fall through */ }
      return Object.prototype.hasOwnProperty.call(memory, k) ? memory[k] : null;
    },
    set: function (k, v) {
      memory[k] = String(v);
      try { if (ls) ls.setItem(k, String(v)); } catch (e) { /* memory only */ }
    }
  };
})();
