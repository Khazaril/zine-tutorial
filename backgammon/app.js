/* Backgammon UI: SVG board, touch/mouse input, game flow, persistence. */
(() => {
  'use strict';

  const E = window.BGEngine;
  const { WHITE, BLACK, BAR, OFF } = E;
  const SAVE_KEY = 'backgammon.save.v1';

  // ---------------------------------------------------------------------------
  // Geometry, in a fixed landscape frame. In portrait the whole board is rotated
  // 90 degrees and text is counter-rotated so it stays upright.
  // ---------------------------------------------------------------------------
  const W = 1100, H = 800, M = 38;
  const TRAY_W = 84, GAP = 14, BAR_W = 82;
  const PLAY_L = M, PLAY_R = W - M - TRAY_W - GAP;
  const HALF = (PLAY_R - PLAY_L - BAR_W) / 2;
  const PW = HALF / 6;
  const R = 31;
  const TOP = M, BOT = H - M;
  const PH = (BOT - TOP) * 0.42;
  const BAR_X = PLAY_L + HALF + BAR_W / 2;
  const TRAY_L = PLAY_R + GAP, TRAY_R = W - M;
  const SLAB = 19;

  const isTop = (i) => i >= 12;
  function pointX(i) {
    if (i < 6) return PLAY_R - (i + 0.5) * PW;
    if (i < 12) return PLAY_L + HALF - (i - 6 + 0.5) * PW;
    if (i < 18) return PLAY_L + (i - 12 + 0.5) * PW;
    return PLAY_L + HALF + BAR_W + (i - 18 + 0.5) * PW;
  }
  function step(n, room) { return n <= 1 ? 0 : Math.min(2 * R, (room - 2 * R) / (n - 1)); }
  function checkerXY(i, k, n) {
    const off = R + k * step(n, PH + 8);
    return { x: pointX(i), y: isTop(i) ? TOP + off : BOT - off };
  }
  function barXY(p, k, n) {
    const room = H / 2 - TOP - 40;
    const off = 40 + R + k * step(n, room);
    return { x: BAR_X, y: p === WHITE ? H / 2 - off : H / 2 + off };
  }
  function slabY(p, k) { return p === WHITE ? BOT - 8 - (k + 1) * SLAB : TOP + 8 + k * SLAB; }
  function diceCenter(p) {
    return { x: p === WHITE ? PLAY_L + HALF + BAR_W + HALF / 2 : PLAY_L + HALF / 2, y: H / 2 };
  }

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  let G = null;          // the saved game
  let sel = null;        // selected source: point index or BAR
  let dests = null;      // Map(destination -> [moves]) for the selection
  let busy = false;      // animation / computer turn in progress
  let portrait = false;
  let animDice = null;   // dice faces shown while rolling
  let cubeHit = null;    // tap target for the cube

  const $ = (id) => document.getElementById(id);
  const svg = $('board'), wrap = $('boardWrap');

  const isHuman = (p) => G.mode === 'pvp' || p === WHITE;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const LEVEL_NAME = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };

  function playerName(p) {
    if (G.mode === 'pvp') return p === WHITE ? 'White' : 'Black';
    return p === WHITE ? 'You' : 'Computer';
  }

  function rand6() {
    const a = new Uint8Array(1);
    do { crypto.getRandomValues(a); } while (a[0] >= 252);
    return (a[0] % 6) + 1;
  }

  function newGame(mode, level, keepScore, cubeOn) {
    const score = keepScore && G ? G.score : [0, 0];
    if (cubeOn === undefined) cubeOn = G ? G.cubeOn : true;
    G = {
      v: 1, mode, level,
      board: E.initialState(),
      turn: WHITE, phase: 'opening',
      dice: [], rolled: [], openDice: null,
      history: [], turnStart: null,
      score, winner: -1, winPts: 0, winKind: 0,
      cubeOn, cube: { value: 1, owner: -1 }, offer: null,
      note: '',
    };
    sel = null; dests = null; busy = false;
    cancelAutoEnd();
    save();
    render();
  }

  function save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(G)); } catch (e) { /* private mode etc. */ }
  }
  function load() {
    try {
      const g = JSON.parse(localStorage.getItem(SAVE_KEY));
      if (g && g.v === 1 && g.board && g.board.pts && g.board.pts.length === 24) {
        // Games saved before the doubling cube existed.
        if (g.cubeOn === undefined) g.cubeOn = true;
        if (!g.cube) g.cube = { value: 1, owner: -1 };
        if (g.offer === undefined) g.offer = null;
        return g;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function allowed() {
    if (!G || G.phase !== 'move') return [];
    return E.allowedMoves(G.board, G.turn, G.dice);
  }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------
  const DEFS = `<defs>
    <radialGradient id="gW" cx="38%" cy="32%" r="75%"><stop offset="0" stop-color="#fffdf7"/><stop offset=".6" stop-color="#ece2cc"/><stop offset="1" stop-color="#cdbb98"/></radialGradient>
    <radialGradient id="gB" cx="38%" cy="32%" r="75%"><stop offset="0" stop-color="#626268"/><stop offset=".6" stop-color="#2d2d31"/><stop offset="1" stop-color="#141416"/></radialGradient>
    <linearGradient id="wood" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5e3d26"/><stop offset=".5" stop-color="#4b2f1c"/><stop offset="1" stop-color="#382114"/></linearGradient>
    <radialGradient id="felt" cx="50%" cy="50%" r="75%"><stop offset="0" stop-color="#2d6c53"/><stop offset="1" stop-color="#1b4636"/></radialGradient>
    <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5"/></filter>
  </defs>`;

  function text(x, y, str, attrs) {
    const rot = portrait ? ` transform="rotate(-90 ${x} ${y})"` : '';
    return `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central"${rot} ${attrs || ''}>${str}</text>`;
  }

  function checker(x, y, p) {
    const fill = p === WHITE ? 'url(#gW)' : 'url(#gB)';
    const rim = p === WHITE ? '#a8916a' : '#0b0b0c';
    const ring = p === WHITE ? 'rgba(140,110,70,.45)' : 'rgba(255,255,255,.13)';
    return `<circle cx="${x}" cy="${y + 3}" r="${R}" fill="rgba(0,0,0,.35)"/>` +
      `<circle cx="${x}" cy="${y}" r="${R}" fill="${fill}" stroke="${rim}" stroke-width="1.5"/>` +
      `<circle cx="${x}" cy="${y}" r="${R * 0.62}" fill="none" stroke="${ring}" stroke-width="2.2"/>`;
  }

  const PIPS = {
    1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]],
    4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
    6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
  };
  function die(cx, cy, size, v, p, used) {
    const face = p === WHITE ? '#fbf6ea' : '#2a2a2e';
    const pip = p === WHITE ? '#2a1a10' : '#f4ead8';
    const s = size / 2, o = size * 0.26, pr = size * 0.085;
    let out = `<g opacity="${used ? 0.28 : 1}">` +
      `<rect x="${cx - s}" y="${cy - s + 3}" width="${size}" height="${size}" rx="${size * 0.18}" fill="rgba(0,0,0,.35)"/>` +
      `<rect x="${cx - s}" y="${cy - s}" width="${size}" height="${size}" rx="${size * 0.18}" fill="${face}" stroke="rgba(0,0,0,.35)" stroke-width="1.5"/>`;
    for (const [dx, dy] of PIPS[v]) out += `<circle cx="${cx + dx * o}" cy="${cy + dy * o}" r="${pr}" fill="${pip}"/>`;
    return out + '</g>';
  }

  /** Lay dice out along the board's long axis (a column in portrait so they read across). */
  function diceRow(p, faces, usedFlags) {
    const c = diceCenter(p);
    const size = faces.length > 2 ? 50 : 60, gap = 14;
    const span = faces.length * size + (faces.length - 1) * gap;
    let out = '';
    faces.forEach((v, k) => {
      const off = -span / 2 + size / 2 + k * (size + gap);
      // In portrait the board is rotated, so lay the dice along y to read left-to-right on screen.
      const x = portrait ? c.x : c.x + off;
      const y = portrait ? c.y + off : c.y;
      out += die(x, y, size, v, p, usedFlags && usedFlags[k]);
    });
    return out;
  }

  function render(opts) {
    if (!G) return;
    opts = opts || {};
    portrait = choosePortrait();
    svg.setAttribute('viewBox', portrait ? `0 0 ${H} ${W}` : `0 0 ${W} ${H}`);
    const b = G.board, out = [DEFS];
    out.push(`<g transform="${portrait ? `translate(${H} 0) rotate(90)` : ''}">`);

    // Frame, felt, bar, tray.
    out.push(`<rect x="0" y="0" width="${W}" height="${H}" rx="28" fill="url(#wood)"/>`);
    out.push(`<rect x="5" y="5" width="${W - 10}" height="${H - 10}" rx="24" fill="none" stroke="rgba(255,220,170,.10)" stroke-width="2"/>`);
    for (const x0 of [PLAY_L, PLAY_L + HALF + BAR_W]) {
      out.push(`<rect x="${x0}" y="${TOP}" width="${HALF}" height="${BOT - TOP}" rx="4" fill="url(#felt)"/>`);
    }
    out.push(`<rect x="${PLAY_L + HALF + 10}" y="${TOP}" width="${BAR_W - 20}" height="${BOT - TOP}" rx="12" fill="rgba(0,0,0,.16)"/>`);
    out.push(`<rect x="${TRAY_L}" y="${TOP}" width="${TRAY_W}" height="${BOT - TOP}" rx="10" fill="#1d130c"/>`);
    out.push(`<line x1="${TRAY_L + 12}" x2="${TRAY_R - 12}" y1="${H / 2}" y2="${H / 2}" stroke="rgba(255,220,170,.14)" stroke-width="2"/>`);

    // Points and their numbers (from the point of view of whoever is playing).
    const viewer = G.mode === 'pvp' ? G.turn : WHITE;
    for (let i = 0; i < 24; i++) {
      const x = pointX(i), top = isTop(i);
      const y0 = top ? TOP : BOT, y1 = top ? TOP + PH : BOT - PH;
      const fill = i % 2 ? '#a9432f' : '#e6d8bb';
      out.push(`<polygon points="${x - PW / 2 + 2},${y0} ${x + PW / 2 - 2},${y0} ${x},${y1}" fill="${fill}" opacity=".95"/>`);
      const num = viewer === WHITE ? i + 1 : 24 - i;
      out.push(text(x, top ? M / 2 + 1 : H - M / 2 + 1, num, 'class="pnum" font-size="17" font-weight="600" fill="rgba(255,232,196,.55)"'));
    }

    const act = (G.phase === 'move' && isHuman(G.turn) && !busy) ? allowed() : [];
    const movable = new Set(act.map((m) => m.from));

    // Destination highlights.
    if (dests && !busy) {
      for (const to of dests.keys()) {
        if (to === OFF) {
          out.push(`<rect class="dest" x="${TRAY_L + 3}" y="${G.turn === WHITE ? H / 2 + 4 : TOP + 3}" width="${TRAY_W - 6}" height="${H / 2 - TOP - 7}" rx="9" fill="#ffd166" opacity=".8"/>`);
        } else {
          const x = pointX(to), top = isTop(to);
          const y0 = top ? TOP : BOT, y1 = top ? TOP + PH : BOT - PH;
          out.push(`<polygon class="dest" points="${x - PW / 2 + 2},${y0} ${x + PW / 2 - 2},${y0} ${x},${y1}" fill="#ffd166" stroke="#fff3c4" stroke-width="3" opacity=".95"/>`);
        }
      }
    }

    // Checkers on points.
    for (let i = 0; i < 24; i++) {
      const v = b.pts[i];
      if (!v) continue;
      const p = v > 0 ? WHITE : BLACK;
      let n = Math.abs(v);
      const shown = opts.hide === i ? n - 1 : n;
      for (let k = 0; k < shown; k++) {
        const c = checkerXY(i, k, n);
        out.push(checker(c.x, c.y, p));
      }
      if (shown > 0) {
        const c = checkerXY(i, shown - 1, n);
        if (n > 5 && shown === n) out.push(text(c.x, c.y, n, `font-size="24" font-weight="700" fill="${p === WHITE ? '#5a4128' : '#e8dcc6'}"`));
        if (sel === i) out.push(`<circle cx="${c.x}" cy="${c.y}" r="${R + 3}" fill="none" stroke="#f2c25b" stroke-width="6"/>`);
        else if (!dests && movable.has(i)) out.push(`<circle cx="${c.x}" cy="${c.y}" r="${R + 1}" fill="none" stroke="#f2c25b" stroke-width="2.5" opacity=".7"/>`);
      }
    }

    // Bar.
    for (const p of [WHITE, BLACK]) {
      const n = b.bar[p];
      const shown = opts.hide === BAR + p ? n - 1 : n;
      for (let k = 0; k < shown; k++) { const c = barXY(p, k, n); out.push(checker(c.x, c.y, p)); }
      if (shown > 0) {
        const c = barXY(p, shown - 1, n);
        if (n > 1) out.push(text(c.x, c.y, n, `font-size="22" font-weight="700" fill="${p === WHITE ? '#5a4128' : '#e8dcc6'}"`));
        if (p === G.turn && (sel === BAR || (!dests && movable.has(BAR)))) {
          out.push(`<circle cx="${c.x}" cy="${c.y}" r="${R + 3}" fill="none" stroke="#f2c25b" stroke-width="${sel === BAR ? 6 : 2.5}"/>`);
        }
      }
    }

    // Borne-off checkers, as edge-on slabs.
    for (const p of [WHITE, BLACK]) {
      const shown = opts.hide === OFF + p ? b.off[p] - 1 : b.off[p];
      for (let k = 0; k < shown; k++) {
        out.push(`<rect x="${TRAY_L + 9}" y="${slabY(p, k)}" width="${TRAY_W - 18}" height="${SLAB - 3}" rx="5" fill="${p === WHITE ? '#e9dec6' : '#2e2e33'}" stroke="${p === WHITE ? '#a8916a' : '#000'}" stroke-width="1.2"/>`);
      }
    }

    // Doubling cube: centred on the bar showing 64, or on its owner's side of the tray.
    if (G.cubeOn) {
      let cx = BAR_X, cy = H / 2, label = 64, glow = false;
      if (G.offer) {
        const c = diceCenter(G.offer.from);
        cx = c.x; cy = c.y; label = G.cube.value * 2; glow = true;
      } else if (G.cube.owner !== -1) {
        cx = (TRAY_L + TRAY_R) / 2; cy = G.cube.owner === WHITE ? H / 2 + 46 : H / 2 - 46; label = G.cube.value;
      }
      const cs = glow ? 70 : 54;
      if (glow || canHumanDouble()) out.push(`<rect x="${cx - cs / 2 - 6}" y="${cy - cs / 2 - 6}" width="${cs + 12}" height="${cs + 12}" rx="14" fill="#ffd166" opacity=".55" class="dest"/>`);
      out.push(`<rect x="${cx - cs / 2}" y="${cy - cs / 2 + 3}" width="${cs}" height="${cs}" rx="10" fill="rgba(0,0,0,.4)"/>` +
        `<rect x="${cx - cs / 2}" y="${cy - cs / 2}" width="${cs}" height="${cs}" rx="10" fill="#f6efe0" stroke="#a8916a" stroke-width="1.5"/>` +
        text(cx, cy + 1, label, `font-size="${glow ? 34 : label > 9 ? 22 : 27}" font-weight="800" fill="#2a1a05"`));
      cubeHit = { x: cx - cs / 2 - 8, y: cy - cs / 2 - 8, s: cs + 16 };
    } else {
      cubeHit = null;
    }

    // Dice.
    if (G.offer) {
      // The offered cube sits where the dice would go.
    } else if (animDice) {
      if (G.phase === 'opening') {
        out.push(diceRow(WHITE, [animDice[0]]));
        out.push(diceRow(BLACK, [animDice[1]]));
      } else {
        out.push(diceRow(G.turn, animDice));
      }
    } else if (G.phase === 'opening' && G.openDice) {
      out.push(diceRow(WHITE, [G.openDice[0]]));
      out.push(diceRow(BLACK, [G.openDice[1]]));
    } else if (G.rolled.length && (G.phase === 'move' || G.phase === 'over')) {
      const faces = E.expandDice(G.rolled[0], G.rolled[1]);
      const rem = G.dice.slice();
      // Used dice are shown first, dimmed.
      const used = faces.map((v) => { const k = rem.indexOf(v); if (k >= 0) { rem.splice(k, 1); return false; } return true; });
      const order = faces.map((v, k) => k).sort((a, c) => (used[c] ? 1 : 0) - (used[a] ? 1 : 0));
      if (G.phase === 'move') out.push(diceRow(G.turn, order.map((k) => faces[k]), order.map((k) => used[k])));
    }

    // "Tap to roll" prompt.
    if (!busy && !animDice && !G.offer && isHuman(G.turn) && (G.phase === 'roll' || G.phase === 'opening')) {
      const c = G.phase === 'opening' ? { x: PLAY_L + HALF + BAR_W + HALF / 2, y: H / 2 } : diceCenter(G.turn);
      const pw = portrait ? 62 : 190, ph = portrait ? 190 : 62;
      out.push(`<g class="rollpill"><rect x="${c.x - pw / 2}" y="${c.y - ph / 2}" width="${pw}" height="${ph}" rx="31" fill="#e8b04a" stroke="rgba(0,0,0,.25)" stroke-width="2"/>` +
        text(c.x, c.y, 'Tap to roll', 'font-size="24" font-weight="700" fill="#2a1a05"') + '</g>');
    }

    // Hit areas (on top, invisible).
    for (let i = 0; i < 24; i++) {
      const top = isTop(i);
      out.push(`<rect class="hit" data-loc="${i}" x="${pointX(i) - PW / 2}" y="${top ? 0 : H / 2}" width="${PW}" height="${H / 2}"/>`);
    }
    out.push(`<rect class="hit" data-loc="${BAR}" x="${PLAY_L + HALF}" y="0" width="${BAR_W}" height="${H}"/>`);
    out.push(`<rect class="hit" data-loc="${OFF}" x="${TRAY_L - GAP / 2}" y="0" width="${W - TRAY_L + GAP / 2}" height="${H}"/>`);
    if (cubeHit && canHumanDouble()) out.push(`<rect class="hit" data-loc="cube" x="${cubeHit.x}" y="${cubeHit.y}" width="${cubeHit.s}" height="${cubeHit.s}"/>`);

    out.push('<g id="fly"></g></g>');
    svg.innerHTML = out.join('');
    updateChrome();
  }

  function choosePortrait() {
    const r = wrap.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    const land = Math.min(r.width / W, r.height / H);
    const port = Math.min(r.width / H, r.height / W);
    return port > land * 1.08;
  }

  // ---------------------------------------------------------------------------
  // Header, status line and buttons
  // ---------------------------------------------------------------------------
  function fmtLoc(loc, p) {
    if (loc === BAR) return 'bar';
    if (loc === OFF) return 'off';
    return p === WHITE ? loc + 1 : 24 - loc;
  }
  function fmtMoves(moves, p) {
    return moves.map((m) => `${fmtLoc(m.from, p)}/${fmtLoc(m.to, p)}${m.hit ? '*' : ''}`).join(' ');
  }

  function statusText() {
    const who = playerName(G.turn);
    const you = G.mode === 'ai' && G.turn === WHITE;
    const note = G.note ? G.note + ' ' : '';
    switch (G.phase) {
      case 'opening':
        if (G.openDice && G.openDice[0] === G.openDice[1]) return `Both rolled <b>${G.openDice[0]}</b>. Roll again.`;
        return 'Roll to start. The higher die moves first.';
      case 'roll': {
        if (G.offer) {
          const taker = 1 - G.offer.from;
          if (!isHuman(taker)) return 'Computer is thinking about your double…';
          return `${playerName(G.offer.from) === 'You' ? 'You offer' : playerName(G.offer.from) + ' offers'} a double to <b>${G.cube.value * 2}</b>.`;
        }
        if (!isHuman(G.turn)) return note + `${who} is rolling…`;
        const dbl = canHumanDouble() ? `, or double to <b>${G.cube.value * 2}</b>` : '';
        return note + (you ? `<b>Your turn.</b> Roll${dbl}.` : `<b>${who}</b> to roll${dbl}.`);
      }
      case 'move': {
        const roll = `<b>${G.rolled[0]}–${G.rolled[1]}</b>`;
        if (!isHuman(G.turn)) return note + `${who} rolled ${roll}…`;
        const a = allowed();
        const lead = (you ? 'You rolled ' : `${who} rolled `) + roll + '. ';
        if (!a.length) {
          return G.history.length ? note + 'Turn complete.' : note + lead + '<b>No legal moves.</b>';
        }
        if (G.board.bar[G.turn]) return note + lead + 'Enter from the bar.';
        if (sel !== null) return note + 'Tap a glowing point.';
        return note + (G.history.length ? 'Keep going.' : lead + 'Tap a checker.');
      }
      case 'over': {
        const kinds = ['', 'a single game', 'a gammon', 'a backgammon'];
        const w = playerName(G.winner);
        const wins = `<b>${w === 'You' ? 'You win' : w + ' wins'}</b>`;
        if (!G.winKind) return `${playerName(1 - G.winner)} dropped the double. ${wins} ${G.winPts} point${G.winPts > 1 ? 's' : ''}.`;
        return `${wins} with ${kinds[G.winKind]} (+${G.winPts}).`;
      }
    }
    return '';
  }

  function updateChrome() {
    for (const p of [WHITE, BLACK]) {
      $('name' + p).textContent = playerName(p);
      $('pip' + p).textContent = E.pipCount(G.board, p) + ' pips' + (G.mode === 'ai' && p === BLACK ? ` · ${LEVEL_NAME[G.level]}` : '');
      $('score' + p).textContent = G.score[p];
      $('p' + p).classList.toggle('active', (G.phase === 'roll' || G.phase === 'move') && G.turn === p);
    }
    $('status').innerHTML = statusText();

    const main = $('mainBtn'), undo = $('undoBtn');
    const human = isHuman(G.turn);
    main.classList.remove('pulse');
    if (G.phase === 'over') {
      main.textContent = 'New game'; main.disabled = false;
    } else if (G.phase === 'opening' || G.phase === 'roll') {
      main.textContent = 'Roll'; main.disabled = busy || !human;
    } else if (G.phase === 'move' && human) {
      main.textContent = 'Roll'; main.disabled = true;
    } else {
      main.textContent = 'Roll'; main.disabled = true;
    }
    undo.disabled = busy || G.phase !== 'move' || !human || !G.history.length;

    const dbl = $('doubleBtn');
    dbl.hidden = !canHumanDouble();
    dbl.textContent = `Double to ${G.cube.value * 2}`;
    undo.hidden = !dbl.hidden;
    // While you move, the only button is Undo: the turn passes by itself.
    main.hidden = G.phase === 'move' && human;
    if (G.offer) main.disabled = true;
  }

  function canHumanDouble() {
    return !!G && G.cubeOn && G.phase === 'roll' && !busy && !animDice && !G.offer &&
      isHuman(G.turn) && E.canDouble(G.cube, G.turn);
  }

  // ---------------------------------------------------------------------------
  // Animation
  // ---------------------------------------------------------------------------
  function sourceXY(b, p, loc) {
    if (loc === BAR) { const n = b.bar[p]; return barXY(p, n - 1, n); }
    const n = E.own(b, p, loc); return checkerXY(loc, n - 1, n);
  }
  function destXY(b, p, loc) {
    if (loc === OFF) return { x: (TRAY_L + TRAY_R) / 2, y: slabY(p, b.off[p] - 1) + SLAB / 2 };
    const n = E.own(b, p, loc); return checkerXY(loc, n - 1, n);
  }

  function fly(from, to, p, dur) {
    return new Promise((resolve) => {
      const layer = document.getElementById('fly');
      if (!layer || dur <= 0) return resolve();
      layer.innerHTML = `<g>${checker(0, 0, p)}</g>`;
      const g = layer.firstChild;
      const t0 = performance.now();
      const dist = Math.hypot(to.x - from.x, to.y - from.y);
      function frame(now) {
        let t = Math.min(1, (now - t0) / dur);
        const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        const lift = Math.sin(Math.PI * t) * Math.min(0.14, dist / 3000);
        g.setAttribute('transform', `translate(${from.x + (to.x - from.x) * e} ${from.y + (to.y - from.y) * e}) scale(${1 + lift})`);
        if (t < 1) requestAnimationFrame(frame); else { layer.innerHTML = ''; resolve(); }
      }
      requestAnimationFrame(frame);
    });
  }

  async function animateAndApply(m, dur) {
    const p = G.turn;
    const from = sourceXY(G.board, p, m.from);
    G.board = E.applyMove(G.board, p, m);
    G.dice = E.removeDie(G.dice, m.die);
    const to = destXY(G.board, p, m.to);
    render({ hide: m.to === OFF ? OFF + p : m.to });
    await fly(from, to, p, dur);
    render();
  }

  async function rollAnimation() {
    for (let k = 0; k < 7; k++) {
      animDice = [rand6(), rand6()];
      render();
      await sleep(55 + k * 8);
    }
    animDice = null;
  }

  // ---------------------------------------------------------------------------
  // Game flow
  // ---------------------------------------------------------------------------
  async function roll() {
    if (busy || !G) return;
    if (G.phase === 'opening') {
      busy = true;
      sel = null; dests = null;
      await rollAnimation();
      const a = rand6(), c = rand6();
      G.openDice = [a, c];
      if (a === c) { busy = false; save(); render(); return; }
      G.turn = a > c ? WHITE : BLACK;
      G.rolled = [a, c];
      G.dice = [a, c];
      G.note = G.mode === 'ai'
        ? (G.turn === WHITE ? `You rolled ${a}, Computer rolled ${c}: you go first.` : `Computer rolled ${c}, you rolled ${a}: Computer goes first.`)
        : `White rolled ${a}, Black rolled ${c}: ${playerName(G.turn)} goes first.`;
      G.openDice = null;
      startTurnMoves();
    } else if (G.phase === 'roll') {
      busy = true;
      sel = null; dests = null;
      await rollAnimation();
      const a = rand6(), c = rand6();
      G.rolled = [a, c];
      G.dice = E.expandDice(a, c);
      startTurnMoves();
    }
  }

  // ---- automatic end of turn ----
  let autoEndTimer = null;
  const AUTO_END_MS = 1000;      // after your last move: time to tap Undo
  const AUTO_PASS_MS = 1800;     // after rolling with no legal moves: time to read why

  function cancelAutoEnd() { clearTimeout(autoEndTimer); autoEndTimer = null; }

  /** If the human has nothing left to play, end the turn after a short pause. */
  function scheduleAutoEnd(ms) {
    cancelAutoEnd();
    if (!G || G.phase !== 'move' || !isHuman(G.turn) || allowed().length) return;
    autoEndTimer = setTimeout(() => {
      autoEndTimer = null;
      if (G.phase === 'move' && isHuman(G.turn) && !busy && !allowed().length) endTurn();
    }, ms);
  }

  function startTurnMoves() {
    G.phase = 'move';
    G.history = [];
    G.turnStart = E.clone(G.board);
    busy = false;
    sel = null; dests = null;
    if (!isHuman(G.turn)) { computerTurn(); return; }
    autoSelectBar();
    save();
    render();
    scheduleAutoEnd(AUTO_PASS_MS);
  }

  function autoSelectBar() {
    if (G.board.bar[G.turn] > 0 && allowed().length) select(BAR, true);
  }

  function select(src, silent) {
    sel = src;
    dests = computeDests(src);
    if (!dests.size) { sel = null; dests = null; }
    if (!silent) render();
  }

  /** Destinations for a checker, including combined moves using several dice. */
  function computeDests(src) {
    const res = new Map();
    const p = G.turn;
    (function dfs(st, dice, from, path) {
      for (const m of E.allowedMoves(st, p, dice)) {
        if (m.from !== from) continue;
        const np = path.concat([m]);
        const prev = res.get(m.to);
        if (!prev || prev.length > np.length || (prev.length === np.length && np[0].die < prev[0].die)) res.set(m.to, np);
        // Don't chain through a hit: hitting should be a deliberate stop.
        if (m.to !== OFF && !m.hit) dfs(E.applyMove(st, p, m), E.removeDie(dice, m.die), m.to, np);
      }
    })(G.board, G.dice, src, []);
    return res;
  }

  async function playPath(path) {
    busy = true;
    G.history.push({ board: E.clone(G.board), dice: G.dice.slice() });
    G.note = '';
    sel = null; dests = null;
    for (const m of path) await animateAndApply(m, 230);
    busy = false;
    if (E.winner(G.board) >= 0) { finishGame(); return; }
    autoSelectBar();
    save();
    render();
    scheduleAutoEnd(AUTO_END_MS);
  }

  function undo() {
    if (busy || !G.history.length || G.phase !== 'move' || !isHuman(G.turn)) return;
    cancelAutoEnd();
    const h = G.history.pop();
    G.board = h.board; G.dice = h.dice;
    sel = null; dests = null;
    autoSelectBar();
    save();
    render();
  }

  function endTurn() {
    cancelAutoEnd();
    G.turn = 1 - G.turn;
    G.phase = 'roll';
    G.dice = []; G.rolled = []; G.history = [];
    sel = null; dests = null;
    G.turnStart = E.clone(G.board);
    save();
    render();
    if (!isHuman(G.turn)) setTimeout(computerPreRoll, 600);
  }

  const paint = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

  // ---- doubling cube ----
  async function computerPreRoll() {
    if (!G || G.phase !== 'roll' || isHuman(G.turn) || busy) return;
    if (G.cubeOn && !G.offer && E.canDouble(G.cube, G.turn)) {
      busy = true; render(); await paint();
      const d = E.shouldDouble(G.board, G.turn, G.level);
      busy = false;
      if (d) {
        G.offer = { from: G.turn };
        save(); render();
        showOffer();
        return;
      }
    }
    roll();
  }

  function offerDouble() {
    if (!canHumanDouble()) return;
    G.offer = { from: G.turn };
    G.note = '';
    sel = null; dests = null;
    save(); render();
    respondToOffer();
  }

  async function respondToOffer() {
    const taker = 1 - G.offer.from;
    if (isHuman(taker)) { showOffer(); return; }
    busy = true; render();
    await sleep(800); await paint();
    const take = E.shouldTake(G.board, taker, G.level);
    busy = false;
    resolveOffer(take);
  }

  function showOffer() {
    const from = G.offer.from, taker = 1 - from;
    const cur = G.cube.value, v = cur * 2;
    const pts = (n) => `${n} point${n > 1 ? 's' : ''}`;
    $('offerCube').textContent = v;
    $('offerTitle').textContent = `${playerName(from)} double${playerName(from) === 'You' ? '' : 's'}`;
    $('offerText').innerHTML = G.mode === 'ai'
      ? `<b>Take</b> to play on for ${pts(v)} (gammons count double), or <b>drop</b> and give up ${pts(cur)} now.`
      : `${playerName(taker)}: <b>take</b> to play on for ${pts(v)}, or <b>drop</b> and lose ${pts(cur)} now.`;
    show('offer');
  }

  function resolveOffer(take) {
    const from = G.offer.from, taker = 1 - from;
    hideAll();
    G.offer = null;
    if (!take) { finishGame({ dropBy: taker }); return; }
    G.cube = { value: G.cube.value * 2, owner: taker };
    const name = playerName(taker);
    G.note = `${name === 'You' ? 'You take' : name + ' takes'}: the cube is at ${G.cube.value}.`;
    save(); render();
    if (!isHuman(G.turn)) setTimeout(roll, 700);
  }

  $('takeBtn').addEventListener('click', () => { if (G && G.offer) resolveOffer(true); });
  $('dropBtn').addEventListener('click', () => { if (G && G.offer) resolveOffer(false); });
  $('doubleBtn').addEventListener('click', offerDouble);

  async function computerTurn() {
    busy = true;
    render();
    await sleep(450);
    // Let the "rolled…" status paint before thinking.
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    const p = G.turn;
    const choice = E.chooseTurn(G.board, p, G.dice, G.level);
    if (!choice.moves.length) {
      G.note = `Computer rolled ${G.rolled[0]}–${G.rolled[1]} and can't move.`;
      render();
      await sleep(1200);
      busy = false;
      endTurn();
      return;
    }
    for (const m of choice.moves) {
      await animateAndApply(m, 400);
      await sleep(130);
    }
    if (E.winner(G.board) >= 0) { busy = false; finishGame(); return; }
    G.note = `Computer played ${G.rolled[0]}–${G.rolled[1]}: ${fmtMoves(choice.moves, p)}.`;
    await sleep(300);
    busy = false;
    endTurn();
  }

  function finishGame(drop) {
    let w, kind, pts;
    if (drop) { w = 1 - drop.dropBy; kind = 0; pts = G.cube.value; }
    else { w = E.winner(G.board); kind = E.winValue(G.board, w); pts = kind * (G.cubeOn ? G.cube.value : 1); }
    G.score[w] += pts;
    G.phase = 'over'; G.winner = w; G.winPts = pts; G.winKind = kind; G.note = '';
    sel = null; dests = null;
    save();
    render();
    setTimeout(showGameOver, 450);
  }

  function showGameOver() {
    const w = G.winner;
    const name = playerName(w);
    $('overTitle').textContent = name === 'You' ? 'You win!' : `${name} wins`;
    const kinds = ['', 'Single game', 'Gammon', 'Backgammon'];
    const s = G.mode === 'ai'
      ? `You ${G.score[WHITE]} – ${G.score[BLACK]} Computer`
      : `White ${G.score[WHITE]} – ${G.score[BLACK]} Black`;
    const plus = `+${G.winPts} point${G.winPts > 1 ? 's' : ''}`;
    const how = !G.winKind
      ? `${playerName(1 - w)} declined the double: ${plus}.`
      : `${kinds[G.winKind]}${G.cubeOn && G.cube.value > 1 ? ` × cube ${G.cube.value}` : ''}: ${plus}.`;
    $('overText').innerHTML = `${how}<br>${s}`;
    show('over');
  }

  // ---------------------------------------------------------------------------
  // Input
  // ---------------------------------------------------------------------------
  function onBoardTap(loc) {
    if (busy || !G || G.phase === 'over' || G.offer) return;
    if (loc === 'cube') { offerDouble(); return; }
    if (G.phase === 'opening' || G.phase === 'roll') { if (isHuman(G.turn)) roll(); return; }
    if (G.phase !== 'move' || !isHuman(G.turn)) return;

    if (sel !== null && dests && dests.has(loc)) { playPath(dests.get(loc)); return; }
    if (G.board.bar[G.turn] > 0) { autoSelectBar(); render(); return; }
    if (loc === sel) { sel = null; dests = null; render(); return; }
    if (typeof loc === 'number' && E.own(G.board, G.turn, loc) > 0) {
      select(loc, true);
      if (!dests) G.note = '';
      render();
      return;
    }
    sel = null; dests = null;
    render();
  }

  svg.addEventListener('click', (e) => {
    const el = e.target.closest('[data-loc]');
    if (!el) { onBoardTap(null); return; }
    const raw = el.getAttribute('data-loc');
    onBoardTap(raw === BAR || raw === OFF || raw === 'cube' ? raw : Number(raw));
  });

  $('mainBtn').addEventListener('click', () => {
    if (!G || busy || G.offer) return;
    if (G.phase === 'over') { newGame(G.mode, G.level, true); return; }
    if (G.phase === 'opening' || G.phase === 'roll') { roll(); return; }
    if (G.phase === 'move' && isHuman(G.turn) && !allowed().length) endTurn();
  });
  $('undoBtn').addEventListener('click', undo);

  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.modal:not([hidden])')) {
      if (e.key === 'Escape') closeModals();
      return;
    }
    if (e.key === 'd') { offerDouble(); return; }
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); $('mainBtn').click(); }
    else if (e.key === 'Backspace' || e.key === 'u' || (e.key === 'z' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); undo(); }
    else if (e.key === 'Escape') { sel = null; dests = null; render(); }
  });

  // ---------------------------------------------------------------------------
  // Menus
  // ---------------------------------------------------------------------------
  const choice = { mode: 'ai', level: 'normal', cube: 'on' };

  function show(id) { hideAll(); $(id).hidden = false; }
  function hideAll() { for (const m of document.querySelectorAll('.modal')) m.hidden = true; }
  /** Close dialogs, but never lose a pending take/drop decision. */
  function closeModals() {
    hideAll();
    if (G && G.offer && isHuman(1 - G.offer.from)) showOffer();
  }
  function menuChoice() { choice.mode = G.mode; choice.level = G.level; choice.cube = G.cubeOn ? 'on' : 'off'; syncSeg(); }

  function syncSeg() {
    for (const seg of document.querySelectorAll('.seg')) {
      const name = seg.dataset.name;
      for (const b of seg.querySelectorAll('button')) b.classList.toggle('on', b.dataset.value === choice[name]);
    }
    $('levelField').style.display = choice.mode === 'ai' ? '' : 'none';
  }
  for (const seg of document.querySelectorAll('.seg')) {
    seg.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      choice[seg.dataset.name] = b.dataset.value;
      syncSeg();
    });
  }

  $('menuBtn').addEventListener('click', () => {
    menuChoice();
    show('menu');
  });
  $('newGameBtn').addEventListener('click', () => {
    if (busy) return;
    const cubeOn = choice.cube === 'on';
    const same = choice.mode === G.mode && choice.level === G.level && cubeOn === G.cubeOn;
    hideAll();
    newGame(choice.mode, choice.level, same, cubeOn);
  });
  $('closeMenuBtn').addEventListener('click', closeModals);
  $('rulesBtn').addEventListener('click', () => show('rules'));
  $('closeRulesBtn').addEventListener('click', closeModals);
  $('resetScoreBtn').addEventListener('click', () => {
    G.score = [0, 0]; save(); render();
    $('resetScoreBtn').textContent = 'Score reset';
    setTimeout(() => { $('resetScoreBtn').textContent = 'Reset score'; }, 1200);
  });
  $('againBtn').addEventListener('click', () => { hideAll(); newGame(G.mode, G.level, true); });
  $('overMenuBtn').addEventListener('click', () => { menuChoice(); show('menu'); });
  for (const m of document.querySelectorAll('.modal')) {
    m.addEventListener('click', (e) => { if (e.target === m && m.id !== 'offer') closeModals(); });
  }

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------
  new ResizeObserver(() => { if (!busy) render(); }).observe(wrap);

  const saved = load();
  if (saved) {
    G = saved;
    if (G.offer) {
      // A double was on the table when the app closed.
      render();
      if (isHuman(1 - G.offer.from)) showOffer(); else respondToOffer();
    } else if (!isHuman(G.turn) && (G.phase === 'move' || G.phase === 'roll')) {
      // A computer turn that was interrupted restarts from the top of its turn.
      if (G.turnStart) G.board = G.turnStart;
      G.phase = 'roll'; G.dice = []; G.rolled = []; G.history = [];
      render();
      setTimeout(computerPreRoll, 700);
    } else {
      autoSelectBar();
      render();
      scheduleAutoEnd(AUTO_PASS_MS);
    }
  } else {
    newGame('ai', 'normal', false);
    show('rules');
  }

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
