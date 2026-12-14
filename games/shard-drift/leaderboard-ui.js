/*
 * Shard Drift — global leaderboard UI: the Run over board, the title
 * screen's top 10 and the top-100 drop-down panel. The network client is
 * leaderboard.js (Supabase REST via fetch).
 */
import './leaderboard.js';
import { STORAGE_KEYS } from './config.js';
import { storage } from './storage.js';

const Board = globalThis.ShardDriftLeaderboard || null;

// root: the game's container. on(target, type, fn): listener helper tied to
// the game's lifetime. isDestroyed(): true once the game is torn down.
export function createLeaderboardUI(root, on, isDestroyed) {
  var $ = function (sel) { return root.querySelector(sel); };

  // ── Global leaderboard ─────────────────────────────────────────────────
  // Each finished run is sent to the board (which keeps the player's best);
  // then the top of the board is shown on the Run over screen. Failures
  // only affect this panel: the game never waits for the network.
  var boardEl = $('[data-board]');
  var boardYou = $('[data-board-you]');
  var boardList = $('[data-board-list]');
  var boardToken = 0;

  function playerId() {
    var id = storage.get(STORAGE_KEYS.player);
    if (!Board.isPlayerId(id)) {
      id = Board.newPlayerId();
      storage.set(STORAGE_KEYS.player, id);
    }
    return id;
  }

  function recordRun(score) {
    if (!Board) return;
    var token = ++boardToken;
    var id = playerId();
    // A run that couldn't be sent earlier (offline) rides along: the board
    // only keeps the best, so sending the higher of the two is enough.
    var pending = parseInt(storage.get(STORAGE_KEYS.pending), 10) || 0;
    var send = Math.max(score, pending);
    boardEl.hidden = false;
    boardYou.textContent = 'Saving your score…';
    boardList.textContent = '';
    var me = null;
    Board.submit(id, send).then(function (res) {
      me = res;
      storage.set(STORAGE_KEYS.pilot, res.name);
      storage.set(STORAGE_KEYS.pending, 0);
    }, function () {
      storage.set(STORAGE_KEYS.pending, send);
    }).then(function () {
      return Board.top(10);
    }).then(function (rows) {
      if (token !== boardToken || isDestroyed()) return;
      renderBoard(rows, me);
    }, function () {
      if (token !== boardToken || isDestroyed()) return;
      boardYou.textContent = 'The leaderboard is unavailable right now.' +
        (me ? '' : ' Your score will be sent after your next run.');
    });
  }

  function renderBoard(rows, me) {
    var pilot = me ? me.name : storage.get(STORAGE_KEYS.pilot);
    if (me) {
      boardYou.textContent = '';
      boardYou.appendChild(document.createTextNode('You fly as '));
      var b = document.createElement('strong');
      b.textContent = me.name;
      boardYou.appendChild(b);
      boardYou.appendChild(document.createTextNode(' · best ' + me.best.toLocaleString() + ' · #' + me.place));
    } else {
      boardYou.textContent = "Your score couldn't be saved right now. It will be sent after your next run.";
    }
    fillBoardList(boardList, rows, pilot, false);
    loadTitleBoard(rows); // keep the title panel in step
  }

  // Rows of a board list: place, pilot, score (and date in the full list).
  // Text goes in with textContent only.
  function fillBoardList(list, rows, pilot, withDate) {
    list.textContent = '';
    if (!rows.length) {
      var empty = document.createElement('li');
      empty.className = 'sd-board-empty';
      empty.textContent = 'No scores yet. Be the first!';
      list.appendChild(empty);
      return;
    }
    rows.forEach(function (r, i) {
      var li = document.createElement('li');
      if (pilot && r.name === pilot) li.className = 'is-you';
      var cells = [['sd-board-rank', String(i + 1)], ['sd-board-name', r.name], ['sd-board-score', r.score.toLocaleString()]];
      if (withDate) cells.push(['sd-board-date', formatBoardDate(r.updatedAt)]);
      cells.forEach(function (c) {
        var span = document.createElement('span');
        span.className = c[0];
        span.textContent = c[1];
        li.appendChild(span);
      });
      list.appendChild(li);
    });
  }

  function formatBoardDate(iso) {
    var d = iso ? new Date(iso) : null;
    if (!d || isNaN(d.getTime())) return '';
    try { return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); }
    catch (e) { return d.toISOString().slice(0, 10); }
  }

  function boardStatus(list, text) {
    list.textContent = '';
    var li = document.createElement('li');
    li.className = 'sd-board-empty';
    li.textContent = text;
    list.appendChild(li);
  }

  // Title screen: the top 10, fetched when the game loads (or reused from
  // the Run over screen's fetch).
  // Two copies: in the arena beside the title card, and on the page under
  // the game for small arenas. CSS shows whichever fits.
  var titleBoards = Array.prototype.slice.call(root.querySelectorAll('[data-title-board]'));
  var titleBoardLists = Array.prototype.slice.call(root.querySelectorAll('[data-title-board-list]'));
  var titleBoardToken = 0;
  function loadTitleBoard(rows) {
    if (!Board) return;
    titleBoards.forEach(function (el) { el.hidden = false; });
    var token = ++titleBoardToken;
    var pilot = storage.get(STORAGE_KEYS.pilot);
    var fill = function (r) { titleBoardLists.forEach(function (l) { fillBoardList(l, r.slice(0, 10), pilot, false); }); };
    if (rows) { fill(rows); return; }
    Board.top(10).then(function (r) {
      if (token !== titleBoardToken || isDestroyed()) return;
      fill(r);
    }, function () {
      if (token !== titleBoardToken || isDestroyed()) return;
      titleBoardLists.forEach(function (l) { boardStatus(l, 'The leaderboard is unavailable right now.'); });
    });
  }

  // Top 100 in a drop-down panel, like Rules & guide. Fetched fresh on
  // every open.
  var lbDialog = $('.sd-lb-doc');
  var lbBody = $('[data-lb-body]');
  var lbYou = $('[data-lb-you]');
  var lbList = $('[data-lb-list]');
  var lbOpener = null;
  var lbToken = 0;
  function openLeaderboard(opener) {
    if (!Board || lbDialog.open) return;
    lbOpener = opener || null;
    if (typeof lbDialog.showModal === 'function') lbDialog.showModal();
    else lbDialog.setAttribute('open', '');
    lbBody.scrollTop = 0;
    lbBody.focus({ preventScroll: true });
    var pilot = storage.get(STORAGE_KEYS.pilot);
    lbYou.textContent = pilot ? 'You fly as ' + pilot + '.' : 'Finish a run to get your pilot name and a place on the board.';
    boardStatus(lbList, 'Loading…');
    var token = ++lbToken;
    Board.top(100).then(function (rows) {
      if (token !== lbToken || isDestroyed()) return;
      fillBoardList(lbList, rows, pilot, true);
      var mine = pilot ? rows.filter(function (r) { return r.name === pilot; })[0] : null;
      if (pilot) {
        lbYou.textContent = mine
          ? 'You fly as ' + pilot + ': #' + (rows.indexOf(mine) + 1) + ' with ' + mine.score.toLocaleString() + '.'
          : 'You fly as ' + pilot + '. You’re not in the top 100 yet.';
      }
    }, function () {
      if (token !== lbToken || isDestroyed()) return;
      boardStatus(lbList, 'The leaderboard couldn’t be loaded. Try again later.');
    });
  }
  function closeLeaderboard() {
    if (!lbDialog.open) return;
    if (typeof lbDialog.close === 'function') lbDialog.close();
    else lbDialog.removeAttribute('open');
  }
  on(lbDialog, 'close', function () {
    lbToken++;
    if (lbOpener && !isDestroyed() && lbOpener.offsetParent) lbOpener.focus({ preventScroll: true });
  });
  on(lbDialog, 'click', function (e) {
    if (e.target !== lbDialog) return;
    var r = lbDialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeLeaderboard();
  });
  loadTitleBoard();

  return { recordRun: recordRun, open: openLeaderboard, close: closeLeaderboard };
}
