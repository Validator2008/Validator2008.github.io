/*
 * Shardfall — leaderboard UI: the game-over board (with "Edit name"), the
 * top 10 beside the arena and the top-100 dialog. Same behaviour as Shard
 * Drift's (leaderboard-ui.js there), on Shardfall's own board.
 */
import * as Board from '/games/shardfall/leaderboard.js';

var KEYS = { player: 'shardfall.player', pilot: 'shardfall.pilot', pending: 'shardfall.pending' };
var storage = {
  get: function (k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
  set: function (k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } }
};

export function createLeaderboardUI(root) {
  var $ = function (sel) { return root.querySelector(sel); };
  var boardEl = $('[data-board]');
  var boardYou = $('[data-board-you]');
  var boardList = $('[data-board-list]');
  var boardToken = 0;

  function playerId() {
    var id = storage.get(KEYS.player);
    if (!Board.isPlayerId(id)) {
      id = Board.newPlayerId();
      storage.set(KEYS.player, id);
    }
    return id;
  }

  // A ticket from the server for each run; the score goes with it.
  var ticket = null;
  function startRun() {
    ticket = Board.startRun(playerId()).catch(function () { return null; });
  }

  // A score that couldn't be sent (offline) is kept with its ticket and
  // stats and sent after the next run; only the higher of two is kept.
  function readPending() {
    var p = null;
    try { p = JSON.parse(storage.get(KEYS.pending) || 'null'); } catch (e) { p = null; }
    return p && Board.isPlayerId(p.run) && p.score > 0 ? p : null;
  }
  function keepPending(run, score, stats) {
    var p = readPending();
    if (!p || score >= p.score) storage.set(KEYS.pending, JSON.stringify({ run: run, score: score, stats: stats }));
  }
  function dropPending(run) {
    var p = readPending();
    if (!p || p.run === run) storage.set(KEYS.pending, '');
  }

  var NOT_SAVED = {
    offline: "Your score couldn't be saved right now. It will be sent after your next run.",
    noticket: "Your score couldn't be saved: the leaderboard couldn't be reached when this run started.",
    refused: "The leaderboard didn't accept this score."
  };

  function hideBoard() { boardToken++; boardEl.hidden = true; }

  // run: the finished run (its score and run.stats).
  function recordRun(run) {
    var score = run.score, stats = Board.runStats(run);
    var token = ++boardToken;
    var id = playerId();
    var runTicket = ticket || Promise.resolve(null);
    ticket = null;
    var pending = readPending();
    boardEl.hidden = false;
    boardYou.textContent = 'Saving your score…';
    boardList.textContent = '';
    var me = null, why = 'offline';
    var earlier = pending ? Board.submit(id, pending.run, pending.score, pending.stats).then(function (res) {
      me = res;
      dropPending(pending.run);
    }, function (err) {
      if (!err.retry) dropPending(pending.run);
    }) : Promise.resolve();
    earlier.then(function () {
      return runTicket;
    }).then(function (runId) {
      if (!runId) { why = 'noticket'; throw new Error('no ticket'); }
      return Board.submit(id, runId, score, stats).catch(function (err) {
        if (err.retry) keepPending(runId, score, stats);
        else why = 'refused';
        throw err;
      });
    }).then(function (res) {
      me = res;
    }, function () { /* me stays as it was; why says what happened */ }).then(function () {
      if (me) storage.set(KEYS.pilot, me.name);
      if (token === boardToken) renderYou(me, why);
      return Board.top(10);
    }).then(function (rows) {
      if (token !== boardToken) return;
      fillBoardList(boardList, rows.slice(0, 5), me ? me.name : storage.get(KEYS.pilot), false);
      loadTitleBoard(rows);
    }, function () {
      if (token !== boardToken) return;
      if (me) boardStatus(boardList, 'The leaderboard is unavailable right now.');
      else boardYou.textContent = why === 'offline'
        ? 'The leaderboard is unavailable right now. Your score will be sent after your next run.'
        : NOT_SAVED[why];
    });
  }

  // "You fly as <name> · best · #place", with Edit name.
  var current = null;
  function renderYou(me, why) {
    current = me;
    boardYou.setAttribute('aria-live', 'polite');
    boardYou.textContent = '';
    if (!me) {
      boardYou.textContent = NOT_SAVED[why] || NOT_SAVED.offline;
      return;
    }
    boardYou.appendChild(document.createTextNode('You fly as '));
    var b = document.createElement('strong');
    b.textContent = me.name;
    boardYou.appendChild(b);
    boardYou.appendChild(document.createTextNode(' · best ' + me.best.toLocaleString('en') + ' · #' + me.place + ' '));
    var edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'sf-name-edit';
    edit.textContent = 'Edit name';
    edit.setAttribute('aria-label', 'Edit pilot name');
    edit.addEventListener('click', openNameEditor);
    boardYou.appendChild(edit);
  }

  var NAME_HINT = 'Letters and numbers, up to ' + Board.NAME_MAX + ' characters.';
  var BAD_NAME = 'Use only letters, numbers and single spaces (up to ' + Board.NAME_MAX + ' characters).';
  function openNameEditor() {
    if (!current) return;
    var token = boardToken;
    boardYou.removeAttribute('aria-live');
    boardYou.textContent = '';
    var form = document.createElement('form');
    form.className = 'sf-name-form';
    form.noValidate = true;
    var label = document.createElement('label');
    label.className = 'sf-name-label';
    label.htmlFor = 'sf-pilot-name';
    label.textContent = 'Pilot name';
    var input = document.createElement('input');
    input.type = 'text';
    input.id = 'sf-pilot-name';
    input.className = 'sf-name-input';
    input.value = current.name;
    input.maxLength = Board.NAME_MAX;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('autocapitalize', 'words');
    input.setAttribute('enterkeyhint', 'done');
    input.setAttribute('aria-describedby', 'sf-pilot-name-hint');
    var save = document.createElement('button');
    save.type = 'submit';
    save.className = 'sf-small-btn sf-name-save';
    save.textContent = 'Save';
    var cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'sf-small-btn';
    cancel.textContent = 'Cancel';
    var hint = document.createElement('p');
    hint.id = 'sf-pilot-name-hint';
    hint.className = 'sf-name-hint';
    hint.setAttribute('aria-live', 'polite');
    hint.textContent = NAME_HINT;
    form.appendChild(label);
    form.appendChild(input);
    form.appendChild(save);
    form.appendChild(cancel);
    form.appendChild(hint);
    boardYou.appendChild(form);

    function setHint(text, isError) {
      hint.textContent = text;
      hint.classList.toggle('is-error', !!isError);
      input.setAttribute('aria-invalid', isError ? 'true' : 'false');
    }
    function check() {
      var ok = Board.cleanName(input.value);
      save.disabled = !ok;
      if (ok || input.value === '') setHint(ok ? NAME_HINT : 'Enter a name.', !ok && input.value !== '');
      else setHint(BAD_NAME, true);
      return ok;
    }
    function close() {
      if (token === boardToken) renderYou(current);
      var edit = boardYou.querySelector('.sf-name-edit');
      if (edit) edit.focus({ preventScroll: true });
    }
    input.addEventListener('input', check);
    cancel.addEventListener('click', close);
    form.addEventListener('keydown', function (e) {
      e.stopPropagation(); // typing must not steer or restart the game
      if (e.key === 'Escape' || e.key === 'Esc') { e.preventDefault(); close(); }
    });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = check();
      if (!name) { input.focus(); return; }
      if (name === current.name) { close(); return; }
      input.disabled = save.disabled = cancel.disabled = true;
      setHint('Saving…', false);
      Board.rename(playerId(), name).then(function (saved) {
        storage.set(KEYS.pilot, saved);
        current.name = saved;
        close();
        Board.top(10).then(function (rows) {
          if (token !== boardToken) return;
          fillBoardList(boardList, rows.slice(0, 5), saved, false);
          loadTitleBoard(rows);
        }, function () { /* the list keeps the old name until next time */ });
      }, function (err) {
        if (token !== boardToken) return;
        input.disabled = cancel.disabled = false;
        save.disabled = false;
        var reason = err && err.reason;
        setHint(reason === 'taken' ? 'That name is already taken. Try another one.'
          : reason === 'invalid' ? BAD_NAME
          : reason === 'unknown' ? 'Finish a run first, then you can choose a name.'
          : 'Couldn’t save the name right now. Try again.', true);
        input.focus();
      });
    });
    check();
    input.focus({ preventScroll: true });
    input.select();
  }

  // Rows: place, pilot, score (and date in the full list). Text goes in
  // with textContent only.
  function fillBoardList(list, rows, pilot, withDate) {
    list.textContent = '';
    if (!rows.length) {
      boardStatus(list, 'No scores yet. Be the first!');
      return;
    }
    rows.forEach(function (r, i) {
      var li = document.createElement('li');
      if (pilot && r.name === pilot) li.className = 'is-you';
      var cells = [['sf-rank', String(i + 1)], ['sf-pilot', r.name], ['sf-score', r.score.toLocaleString('en')]];
      if (withDate) cells.push(['sf-date', formatDate(r.updatedAt)]);
      cells.forEach(function (c) {
        var span = document.createElement('span');
        span.className = c[0];
        span.textContent = c[1];
        li.appendChild(span);
      });
      list.appendChild(li);
    });
  }
  function formatDate(iso) {
    var d = iso ? new Date(iso) : null;
    if (!d || isNaN(d.getTime())) return '';
    try { return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); }
    catch (e) { return d.toISOString().slice(0, 10); }
  }
  function boardStatus(list, text) {
    list.textContent = '';
    var li = document.createElement('li');
    li.className = 'sf-board-empty';
    li.textContent = text;
    list.appendChild(li);
  }

  // Top 10 beside the arena: fetched on load, refreshed after each run.
  var titleList = $('[data-title-board-list]');
  var titleToken = 0;
  function loadTitleBoard(rows) {
    if (!titleList) return;
    var token = ++titleToken;
    var pilot = storage.get(KEYS.pilot);
    if (rows) { fillBoardList(titleList, rows.slice(0, 10), pilot, false); return; }
    boardStatus(titleList, 'Loading…');
    Board.top(10).then(function (r) {
      if (token === titleToken) fillBoardList(titleList, r, pilot, false);
    }, function () {
      if (token === titleToken) boardStatus(titleList, 'The leaderboard is unavailable right now.');
    });
  }

  // Top 100 in a dialog, fetched fresh on every open.
  var dialog = $('.sf-lb');
  var lbYou = $('[data-lb-you]');
  var lbList = $('[data-lb-list]');
  var lbToken = 0, opener = null;
  function open(from) {
    if (dialog.open) return;
    opener = from || null;
    if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
    var pilot = storage.get(KEYS.pilot);
    lbYou.textContent = pilot ? 'You fly as ' + pilot + '.' : 'Finish a run to get your pilot name and a place on the board.';
    boardStatus(lbList, 'Loading…');
    var token = ++lbToken;
    Board.top(100).then(function (rows) {
      if (token !== lbToken) return;
      fillBoardList(lbList, rows, pilot, true);
      var mine = pilot ? rows.filter(function (r) { return r.name === pilot; })[0] : null;
      if (pilot) {
        lbYou.textContent = mine
          ? 'You fly as ' + pilot + ': #' + (rows.indexOf(mine) + 1) + ' with ' + mine.score.toLocaleString('en') + '.'
          : 'You fly as ' + pilot + '. You’re not in the top 100 yet.';
      }
    }, function () {
      if (token === lbToken) boardStatus(lbList, 'The leaderboard couldn’t be loaded. Try again later.');
    });
  }
  function close() {
    if (!dialog.open) return;
    if (typeof dialog.close === 'function') dialog.close(); else dialog.removeAttribute('open');
  }
  dialog.addEventListener('close', function () {
    lbToken++;
    if (opener && opener.offsetParent) opener.focus({ preventScroll: true });
  });
  dialog.addEventListener('click', function (e) {
    if (e.target !== dialog) return;
    var r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
  });
  dialog.addEventListener('keydown', function (e) { e.stopPropagation(); });
  dialog.querySelector('[data-lb-close]').addEventListener('click', close);
  root.querySelectorAll('[data-open-board]').forEach(function (b) {
    b.addEventListener('click', function () { open(b); });
  });
  loadTitleBoard();

  return { startRun: startRun, recordRun: recordRun, hide: hideBoard, open: open, close: close,
    get isOpen() { return dialog.open; } };
}
