(() => {
'use strict';

/* ============================================================
   Spiralling: plot how dangerous a thought FEELS (x) against
   how dangerous it actually IS to your safety (y).
   All data lives in this browser (localStorage). No accounts.
   ============================================================ */

const KEY = 'spiralling:v1';
const UIKEY = 'spiralling:ui';
const DAY = 864e5;

/* Zones: the matrix is a signal-detection grid.
   alarm vs reality -> hit / false alarm / miss / correct rejection. */
const ZONES = {
  settled: {
    name: 'Settled', sub: 'calm & correct', sdt: 'Correct rejection', color: 'var(--z-settled)',
    what: 'It is safe, and it feels safe. Your alarm and reality agree.',
    psych: 'Your reference point. Worth noticing what calm feels like in your body, so you can recognise the gap when the alarm gets loud.',
    tryit: ['Notice three calm cues: jaw, shoulders, breath.', 'What made this easy to see as safe? Keep that move for later.']
  },
  spiral: {
    name: 'The Spiral', sub: 'false alarm', sdt: 'False alarm', color: 'var(--z-spiral)',
    what: 'Low real danger, loud alarm. This is where overthinking lives.',
    psych: 'Usual suspects: catastrophising, rumination, mind-reading, intolerance of uncertainty, and safety behaviours (checking, reassurance-seeking) that feel like relief but feed the loop. Brains are built to prefer false alarms over misses (the smoke-detector principle), so this is a sensitive alarm, not a broken one.',
    tryit: ['Name it: "I\'m having the thought that…" (it is a thought, not a fact).', 'Evidence for and against. Likelihood vs how bad it would really be.', 'Is there an action? Do it or schedule it. If not, park it in a 15-minute worry window.', 'Skip the checking or reassurance loop for 20 minutes.']
  },
  signal: {
    name: 'Real Alarm', sub: 'alarm is right', sdt: 'Hit', color: 'var(--z-signal)',
    what: 'Real danger, and you see it. The alarm is doing its job.',
    psych: 'Fear is useful here: it narrows attention toward action. The risk is freezing or flooding instead of acting.',
    tryit: ['Size the response to the problem: urgent for danger, calm and practical for ordinary real problems (a lost phone, a rude comment).', 'What is the one next step, and by when?', 'Do it, then let the alarm stand down.', 'If it is bigger than you, ask for help now.']
  },
  blind: {
    name: 'Blind Spot', sub: 'missed signal', sdt: 'Miss', color: 'var(--z-blind)',
    what: 'Real danger, but you feel fine. The costliest zone, because nothing prompts you to act.',
    psych: 'Typical drivers: normalcy bias, optimism bias, avoidance, numbing, and getting used to a risk until it stops registering.',
    tryit: ['What would a cautious friend notice here?', 'What am I avoiding looking at?', 'Check one fact today.']
  }
};
const ZONE_ORDER = ['settled', 'signal', 'blind', 'spiral'];
const TAGS = ['Work', 'Social', 'Relationships', 'Health', 'Money', 'Future', 'Past', 'Other'];
const RANGES = [['today', 'Today'], ['7d', '7 days'], ['30d', '30 days'], ['all', 'All']];

/* ---------------- state ---------------- */
const params = new URLSearchParams(location.search);
const state = {
  entries: [],
  ui: { range: '30d', heat: true, home: true, arrows: true },
  tab: 'plot',
  draft: null,
  demo: params.has('demo')
};

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const clamp = (v, a = 0, b = 100) => Math.max(a, Math.min(b, v));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 9));
const sgn = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(Math.round(n));
const zoneOf = (x, y) => (x >= 50 ? (y >= 50 ? 'signal' : 'spiral') : (y >= 50 ? 'blind' : 'settled'));

function sanitise(e) {
  if (!e || typeof e !== 'object') return null;
  const x = Number(e.x), y = Number(e.y), t = Number(e.t);
  if (![x, y, t].every(Number.isFinite)) return null;
  const out = { id: String(e.id || uid()), t, x: clamp(Math.round(x)), y: clamp(Math.round(y)), note: String(e.note || '').slice(0, 2000), tags: Array.isArray(e.tags) ? e.tags.map(String).slice(0, 8) : [], after: null };
  out.check = null;
  if (e.check && Array.isArray(e.check.ids)) out.check = { ids: e.check.ids.map(String).slice(0, 40), score: clamp(Math.round(Number(e.check.score) || 0)) };
  if (e.after && Number.isFinite(Number(e.after.x)) && Number.isFinite(Number(e.after.y))) {
    out.after = { x: clamp(Math.round(Number(e.after.x))), y: clamp(Math.round(Number(e.after.y))), t: Number(e.after.t) || t };
  }
  return out;
}

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && Array.isArray(raw.entries)) state.entries = raw.entries.map(sanitise).filter(Boolean);
  } catch (_) { /* start empty */ }
  try {
    const ui = JSON.parse(localStorage.getItem(UIKEY) || 'null');
    if (ui) Object.assign(state.ui, ui);
  } catch (_) { /* defaults */ }
}
function save() {
  if (state.demo) return true;
  try {
    localStorage.setItem(KEY, JSON.stringify({ version: 1, entries: state.entries }));
    return true;
  } catch (_) {
    toast('Could not save. Storage may be full or blocked.');
    return false;
  }
}
function saveUi() { if (!state.demo) { try { localStorage.setItem(UIKEY, JSON.stringify(state.ui)); } catch (_) {} } }

/* ---------------- ranges + stats ---------------- */
function startOfToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }
function windowFor(range, prior = false) {
  const now = Date.now();
  if (range === 'all') return prior ? null : [0, Infinity];
  if (range === 'today') { const s = startOfToday(); return prior ? [s - DAY, s] : [s, Infinity]; }
  const len = (range === '7d' ? 7 : 30) * DAY;
  return prior ? [now - 2 * len, now - len] : [now - len, Infinity];
}
const inWin = (e, w) => w && e.t >= w[0] && e.t < w[1];
const current = () => state.entries.filter(e => inWin(e, windowFor(state.ui.range))).sort((a, b) => a.t - b.t);
const previous = () => { const w = windowFor(state.ui.range, true); return w ? state.entries.filter(e => inWin(e, w)) : []; };

function summarise(list) {
  const n = list.length;
  const counts = { settled: 0, spiral: 0, signal: 0, blind: 0 };
  let sx = 0, sy = 0;
  list.forEach(e => { counts[zoneOf(e.x, e.y)]++; sx += e.x; sy += e.y; });
  const cx = n ? sx / n : 50, cy = n ? sy / n : 50;
  const top = ZONE_ORDER.slice().sort((a, b) => counts[b] - counts[a])[0];
  return { n, counts, cx, cy, gap: n ? cx - cy : 0, top };
}

/* ---------------- svg map ---------------- */
function marker(z, cx, cy, r, fill, stroke, sw, extra = '') {
  const s = `stroke="${stroke}" stroke-width="${sw}" ${extra}`;
  if (z === 'signal') {
    const k = r * 1.3;
    return `<polygon points="${cx},${cy - k} ${cx + k},${cy} ${cx},${cy + k} ${cx - k},${cy}" fill="${fill}" ${s}/>`;
  }
  if (z === 'blind') {
    const k = r * 0.92;
    return `<rect x="${cx - k}" y="${cy - k}" width="${k * 2}" height="${k * 2}" rx="${r * 0.18}" fill="${fill}" ${s}/>`;
  }
  const c = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" ${s}/>`;
  return z === 'spiral' ? c + `<circle cx="${cx}" cy="${cy}" r="${r * 0.32}" fill="var(--bg)" opacity="0.8"/>` : c;
}
function markerSvg(z, size = 18) {
  return `<svg viewBox="-3.4 -3.4 6.8 6.8" width="${size}" height="${size}" aria-hidden="true">${marker(z, 0, 0, 2.3, ZONES[z].color, 'none', 0)}</svg>`;
}
function spiralPath(cx, cy, turns, maxR) {
  let d = '';
  const steps = turns * 40;
  for (let i = 0; i <= steps; i++) {
    const th = (i / 40) * Math.PI * 2;
    const r = maxR * (i / steps);
    const x = cx + r * Math.cos(th), y = cy + r * Math.sin(th);
    d += (i ? 'L' : 'M') + x.toFixed(2) + ' ' + y.toFixed(2);
  }
  return d;
}

function drawMap(svg, o) {
  const sfx = o.sfx || 'a';
  const Y = y => 100 - y;
  let h = `<defs>
    <radialGradient id="heat${sfx}"><stop offset="0" stop-color="#c07d00" stop-opacity=".2"/><stop offset="1" stop-color="#c07d00" stop-opacity="0"/></radialGradient>
    <marker id="arr${sfx}" viewBox="0 0 6 6" refX="5" refY="3" markerUnits="userSpaceOnUse" markerWidth="2.6" markerHeight="2.6" orient="auto"><path d="M0 0L6 3L0 6z" fill="var(--text-2)"/></marker>
  </defs>`;
  // quadrant tints (svg y runs downward: top = high actual)
  h += `<rect x="0" y="0" width="50" height="50" fill="var(--z-blind)" opacity=".13"/>`;
  h += `<rect x="50" y="0" width="50" height="50" fill="var(--z-signal)" opacity=".13"/>`;
  h += `<rect x="0" y="50" width="50" height="50" fill="var(--z-settled)" opacity=".13"/>`;
  h += `<rect x="50" y="50" width="50" height="50" fill="var(--z-spiral)" opacity=".13"/>`;
  // grid
  h += `<g stroke="var(--text)" stroke-opacity=".07" stroke-width=".25"><path d="M25 0V100M75 0V100M0 25H100M0 75H100"/></g>`;
  h += `<g stroke="var(--text)" stroke-opacity=".32" stroke-width=".35" stroke-dasharray="1.2 1.2"><path d="M50 0V100M0 50H100"/></g>`;
  // zone labels
  const lab = (z, x, yy, anchor, y2) => `<g text-anchor="${anchor}" fill="var(--text)">
      <text x="${x}" y="${yy}" font-size="3.9" font-weight="600" font-family="Iowan Old Style,Palatino,Georgia,serif">${ZONES[z].name}</text></g>`;
  h += lab('blind', 3, 7, 'start');
  h += lab('signal', 97, 7, 'end');
  h += lab('settled', 3, 95, 'start');
  h += lab('spiral', 97, 95, 'end');

  const list = o.entries || [];
  if (o.heat) list.forEach(e => { h += `<circle cx="${e.x}" cy="${Y(e.y)}" r="15" fill="url(#heat${sfx})"/>`; });

  if (o.arrows) list.forEach(e => {
    if (!e.after) return;
    const dx = e.after.x - e.x, dy = e.after.y - e.y;
    const len = Math.hypot(dx, dy);
    if (len < 3) return;
    const k = (len - 3.2) / len;
    h += `<line x1="${e.x}" y1="${Y(e.y)}" x2="${e.x + dx * k}" y2="${Y(e.y + dy * k)}" stroke="var(--text-2)" stroke-opacity=".7" stroke-width=".35" stroke-dasharray="1 .8" marker-end="url(#arr${sfx})"/>`;
  });

  list.forEach(e => {
    const z = zoneOf(e.x, e.y);
    h += marker(z, e.x, Y(e.y), 2.1, ZONES[z].color, 'var(--bg)', 0.5, 'opacity=".95"');
    if (o.arrows && e.after) {
      const za = zoneOf(e.after.x, e.after.y);
      h += marker(za, e.after.x, Y(e.after.y), 2.1, 'none', ZONES[za].color, 0.7);
    }
  });

  if (o.home && o.home.n >= 3) {
    const hx = o.home.cx, hy = Y(o.home.cy);
    h += `<circle cx="${hx}" cy="${hy}" r="5.2" fill="var(--bg)" fill-opacity=".55" stroke="var(--text)" stroke-width=".5" stroke-dasharray="1.2 1"/>`;
    h += `<path d="${spiralPath(hx, hy, 1.7, 3.1)}" fill="none" stroke="var(--text)" stroke-width=".55" stroke-linecap="round"/>`;
    const ly = hy > 88 ? hy - 7.2 : hy + 9;
    h += `<text x="${clamp(hx, 12, 88)}" y="${ly}" text-anchor="middle" font-size="2.6" fill="var(--text)" stroke="var(--bg)" stroke-width=".6" paint-order="stroke">home base</text>`;
  }

  if (o.draft) {
    const z = zoneOf(o.draft.x, o.draft.y), dx = o.draft.x, dy = Y(o.draft.y);
    h += `<g stroke="var(--text)" stroke-opacity=".5" stroke-width=".3" stroke-dasharray=".8 .8"><path d="M${dx} ${dy}V100M${dx} ${dy}H0"/></g>`;
    h += `<g class="pulse">${marker(z, dx, dy, 2.9, ZONES[z].color, 'var(--text)', 0.7)}</g>`;
  }

  if (o.interactive) list.forEach(e => { h += `<circle class="hit" data-id="${e.id}" cx="${e.x}" cy="${Y(e.y)}" r="3.2" fill="transparent"/>`; });
  svg.innerHTML = h;
}

/* ---------------- plot tab ---------------- */
function renderRange() {
  $('#range').innerHTML = RANGES.map(([k, l]) => `<button class="pill ${state.ui.range === k ? 'on' : ''}" data-range="${k}" aria-pressed="${state.ui.range === k}">${l}</button>`).join('');
}
function drawPlot() {
  drawMap($('#map'), {
    entries: state.entries.slice().sort((a, b) => a.t - b.t),
    heat: false, arrows: false, home: null, draft: state.draft, interactive: true, sfx: 'p'
  });
}
function renderLegend() {
  $('#legend').innerHTML = ZONE_ORDER.map(z => `<div class="li">${markerSvg(z, 20)}<div><b>${ZONES[z].name}</b><small>${ZONES[z].sdt}</small></div></div>`).join('');
}
function updateReadout() {
  const r = $('#readout');
  if (!state.draft) { r.textContent = 'Tap the map to plot a thought. Drag to fine-tune.'; return; }
  const z = ZONES[zoneOf(state.draft.x, state.draft.y)];
  r.textContent = `Perceived ${state.draft.x} · Actual ${state.draft.y} → ${z.name}`;
}

let drag = null;
function svgPoint(svg, e) {
  const r = svg.getBoundingClientRect();
  return { x: Math.round(clamp((e.clientX - r.left) / r.width * 100)), y: Math.round(clamp(100 - (e.clientY - r.top) / r.height * 100)) };
}
function bindMap() {
  const map = $('#map');
  map.addEventListener('pointerdown', e => {
    const hit = e.target.closest && e.target.closest('[data-id]');
    drag = { id: hit ? hit.dataset.id : null, sx: e.clientX, sy: e.clientY, pid: e.pointerId };
    if (!drag.id) {
      try { map.setPointerCapture(e.pointerId); } catch (_) {}
      state.draft = svgPoint(map, e); drawPlot(); updateReadout();
    }
  });
  map.addEventListener('pointermove', e => {
    if (!drag) return;
    if (drag.id) {
      // pressed on an existing dot: a real drag means "plot a new one" instead of opening it
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 8) return;
      drag.id = null;
      try { map.setPointerCapture(drag.pid); } catch (_) {}
    }
    state.draft = svgPoint(map, e); drawPlot(); updateReadout();
  });
  map.addEventListener('pointerup', e => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.id) {
      if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 8) openEntrySheet(state.entries.find(x => x.id === d.id), false);
    } else if (state.draft) {
      openEntrySheet({ id: uid(), t: Date.now(), x: state.draft.x, y: state.draft.y, note: '', tags: [], after: null }, true);
    }
  });
  map.addEventListener('pointercancel', () => { drag = null; state.draft = null; drawPlot(); updateReadout(); });
  map.addEventListener('keydown', e => { if (e.key === 'Enter') $('#fab').click(); });
  map.setAttribute('tabindex', '0');
}

/* ---------------- where I live ---------------- */
const BUCKETS = [['in the morning', 5, 12], ['in the afternoon', 12, 17], ['in the evening', 17, 22], ['late at night', 22, 29]];
function bucketOf(t) {
  let hr = new Date(t).getHours(); if (hr < 5) hr += 24;
  return BUCKETS.find(b => hr >= b[1] && hr < b[2]);
}

function renderHome() {
  const el = $('#view-home');
  const list = current(), s = summarise(list);
  const rangeLabel = { today: 'today', '7d': 'the last 7 days', '30d': 'the last 30 days', all: 'all time' }[state.ui.range];
  if (s.n < 3) {
    el.innerHTML = `<div class="card empty"><img src="icon-192.png" alt=""><h3>Not enough to find home yet</h3>
      <p class="note-small">${s.n} plotted in ${rangeLabel}. Log at least 3 moments and your centre of gravity shows up here.</p></div>`;
    return;
  }
  const z = ZONES[s.top], pct = Math.round(s.counts[s.top] / s.n * 100);
  const prev = summarise(previous());
  let h = `<div class="card hero"><div class="eyebrow">You mostly live in</div>
    <div class="big">${markerSvg(s.top, 30)}<span>${z.name}</span></div>
    <p>${pct}% of ${s.n} plots in ${rangeLabel} · ${z.sdt.toLowerCase()}</p>
    <p class="stat-line">Centre of gravity: perceived <b>${Math.round(s.cx)}</b>, actual <b>${Math.round(s.cy)}</b></p></div>`;
  h += `<div class="minimap-box"><svg id="homemap" class="minimap" viewBox="0 0 100 100" role="img" aria-label="Heat map of your plots with your home base marked"></svg></div>`;

  // gap card (+ trend vs previous window)
  let trend = '';
  if (prev.n >= 3) {
    const d = Math.round(s.gap - prev.gap);
    trend = Math.abs(d) < 2 ? `<div class="d">about the same as before</div>`
      : `<div class="d ${d < 0 ? 'good' : 'warn'}">${d < 0 ? '▼' : '▲'} ${Math.abs(d)} pts ${d < 0 ? 'lower' : 'higher'} than the period before</div>`;
  }
  const spiralShare = Math.round(s.counts.spiral / s.n * 100);
  h += `<div class="stats">
    <div class="stat"><div class="v">${sgn(s.gap)}</div><div class="l">Average perception gap</div>${trend}</div>
    <div class="stat"><div class="v">${spiralShare}%</div><div class="l">of plots in The Spiral</div></div></div>`;
  h += `<p class="note-small" style="margin:-4px 2px 14px">Gap = perceived minus actual. Positive means the alarm is louder than the danger.</p>`;

  // zone distribution
  h += `<div class="card"><h3>Where your plots land</h3><div class="bars">` + ZONE_ORDER.map(k => {
    const c = s.counts[k], p = Math.round(c / s.n * 100);
    return `<div class="bar-row">${markerSvg(k, 20)}<div><div class="meta"><span>${ZONES[k].name}</span><span>${p}% · ${c}</span></div><div class="track"><div class="fill ${k}" style="width:${p}%"></div></div></div><span></span></div>`;
  }).join('') + `</div></div>`;

  // time of day for spiral-zone plots
  const sp = list.filter(e => zoneOf(e.x, e.y) === 'spiral');
  if (sp.length >= 3) {
    const tally = BUCKETS.map(b => [b, sp.filter(e => bucketOf(e.t) === b).length]).sort((a, b) => b[1] - a[1])[0];
    h += `<div class="card"><h3>When you spiral</h3><p class="note-small" style="color:var(--text)">${tally[1]} of ${sp.length} Spiral plots happened <b>${tally[0][0]}</b>.</p></div>`;
  }

  // themes
  const by = {};
  list.forEach(e => (e.tags.length ? e.tags : ['Untagged']).forEach(t => { (by[t] = by[t] || []).push(e); }));
  const rows = Object.entries(by).sort((a, b) => b[1].length - a[1].length).slice(0, 6);
  if (rows.length) {
    h += `<div class="card"><h3>What you spiral about</h3><table class="table"><tr><th>Theme</th><th>Plots</th><th>Avg gap</th></tr>` +
      rows.map(([t, es]) => { const g = es.reduce((a, e) => a + e.x - e.y, 0) / es.length; return `<tr><td>${esc(t)}</td><td>${es.length}</td><td>${sgn(g)}</td></tr>`; }).join('') + `</table></div>`;
  }

  // re-rating effect
  const rr = list.filter(e => e.after);
  if (rr.length) {
    const dp = rr.reduce((a, e) => a + (e.after.x - e.x), 0) / rr.length;
    const dg = rr.reduce((a, e) => a + ((e.after.x - e.after.y) - (e.x - e.y)), 0) / rr.length;
    h += `<div class="card"><h3>Does reflecting help?</h3><p class="note-small" style="color:var(--text)">Across ${rr.length} re-rated moment${rr.length > 1 ? 's' : ''}, perceived threat moved <b>${sgn(dp)}</b> and the gap moved <b>${sgn(dg)}</b> after you reflected.</p></div>`;
  }
  el.innerHTML = h;
  drawMap($('#homemap'), { entries: list, heat: true, arrows: false, home: s, sfx: 'h' });
}

/* ---------------- journal ---------------- */
function dayLabel(t) {
  const d = new Date(t), s = startOfToday();
  if (t >= s) return 'Today';
  if (t >= s - DAY) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
}
function renderJournal() {
  const el = $('#view-journal');
  const all = state.entries.slice().sort((a, b) => b.t - a.t);
  if (!all.length) {
    el.innerHTML = `<div class="card empty"><img src="icon-192.png" alt=""><h3>Nothing plotted yet</h3><p class="note-small">Head to the Map and tap where a thought sits.</p></div>`;
    return;
  }
  let h = '', last = '';
  all.forEach(e => {
    const dl = dayLabel(e.t);
    if (dl !== last) { h += `<div class="day">${esc(dl)}</div>`; last = dl; }
    const z = ZONES[zoneOf(e.x, e.y)], zk = zoneOf(e.x, e.y);
    let shift = '';
    if (e.after) {
      const za = zoneOf(e.after.x, e.after.y);
      shift = `<div class="shift">After reflecting: ${ZONES[za].name} (perceived ${sgn(e.after.x - e.x)})</div>`;
    }
    h += `<button class="entry" data-open="${e.id}"><div class="mk">${markerSvg(zk, 22)}</div><div class="body">
      <div class="row1"><span class="zn">${z.name}</span><span>${new Date(e.t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })} · gap ${sgn(e.x - e.y)}</span></div>
      <div class="txt ${e.note ? '' : 'none'}">${e.note ? esc(e.note) : 'No note'}</div>
      ${e.tags.length ? `<div class="tags">${e.tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}${e.check ? `<div class="checkline">Reality check: ${e.check.score}</div>` : ''}${shift}</div></button>`;
  });
  el.innerHTML = h;
}

/* ---------------- sheets ---------------- */
let lastFocus = null;
function openSheet(html) {
  if ($('#sheet').hidden) lastFocus = document.activeElement;
  $('#sheet-body').innerHTML = html;
  $('#sheet').hidden = false; $('#sheet-backdrop').hidden = false;
  $('#sheet').scrollTop = 0; $('#sheet').focus({ preventScroll: true });
}
function closeSheet() {
  $('#sheet').hidden = true; $('#sheet-backdrop').hidden = true;
  $('#sheet-body').innerHTML = '';
  state.draft = null; drawPlot(); updateReadout();
  if (lastFocus && lastFocus.focus) { try { lastFocus.focus({ preventScroll: true }); } catch (_) {} }
}
function sliderBlock(id, label, hint, val) {
  return `<div class="slider"><div class="srow"><label for="${id}">${label}<small>${hint}</small></label><output id="o-${id}">${val}</output></div>
    <input type="range" id="${id}" min="0" max="100" step="1" value="${val}"></div>`;
}
function toLocalInput(t) {
  const d = new Date(t), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
function gapText(x, y) {
  const g = x - y;
  if (y >= 40 && g >= 20) return `It is real, but the alarm is <b>${g}</b> points louder than it needs to be. Handle it, do not panic.`;
  if (g >= 25) return `Alarm is <b>${g}</b> points louder than the danger.`;
  if (g <= -25) return `Danger is <b>${-g}</b> points bigger than the alarm.`;
  return `Alarm and danger are roughly in step (gap <b>${sgn(g)}</b>).`;
}

function openEntrySheet(entry, isNew) {
  const d = JSON.parse(JSON.stringify(entry));
  const afterHtml = () => d.after
    ? `<div class="afterbox"><h3>After reflecting</h3>
        ${sliderBlock('ax', 'Perceived threat', 'now', d.after.x)}
        ${sliderBlock('ay', 'Actual threat', 'now', d.after.y)}
        <p class="note-small" id="ashift"></p>
        <button class="btn link" id="rm-after" type="button">Remove re-rating</button></div>`
    : (isNew ? `<p class="note-small" style="margin-top:12px">Later, open this from the Journal to re-rate it after you have reflected. The arrow shows where your head moved.</p>`
             : `<button class="btn" id="add-after" type="button" style="width:100%;margin-top:14px">Re-rate after reflecting</button>`);

  openSheet(`
    <div class="sheet-head"><h2 id="sheet-title">${isNew ? 'Log a moment' : 'Edit moment'}</h2><button class="icon-btn" data-close aria-label="Close">✕</button></div>
    <div class="when"><label for="when">When did this happen?</label><input type="datetime-local" id="when" value="${toLocalInput(d.t)}" max="${toLocalInput(Date.now())}"></div>
    <div class="zonebanner" id="zb"></div>
    ${sliderBlock('sx', 'Perceived threat', 'how dangerous it feels', d.x)}
    ${sliderBlock('sy', 'Actual threat to safety', 'how dangerous it really is', d.y)}
    <button class="checkbtn" id="run-check" type="button">Can\u2019t judge it right now? Run the reality check</button>
    <p class="note-small" id="checknote"></p>
    <div class="gap" id="gap"></div>
    <details class="help"><summary>How do I rate \u201cactual\u201d?</summary>
      <p>Rate what is really at stake and how real it is, the way a calm, well-informed friend would. Physical safety counts most. Money, belongings and psychological safety (a hostile comment at work, a lost phone) are real too: they score in the middle and need a calm, practical response, not a panic one. Pure embarrassment scores low. If you cannot tell, use the reality check.</p></details>
    <label class="lbl" for="note">What is the thought?</label>
    <textarea id="note" rows="3" placeholder="e.g. They have not replied. They must be angry with me.">${esc(d.note)}</textarea>
    <div class="lbl">Theme</div>
    <div class="chips" id="chips">${TAGS.map(t => `<button type="button" class="chip" data-tag="${t}" aria-pressed="${d.tags.includes(t)}">${t}</button>`).join('')}</div>
    <div class="tryit" id="tryit"></div>
    <div id="after">${afterHtml()}</div>
    <div class="actions">
      ${isNew ? '' : '<button class="btn danger" id="del" type="button">Delete</button>'}
      <button class="btn" data-close type="button">Cancel</button>
      <button class="btn primary" id="save" type="button">Save</button>
    </div>`);

  const refresh = () => {
    const k = zoneOf(d.x, d.y), z = ZONES[k];
    $('#zb').innerHTML = `${markerSvg(k, 32)}<div><div class="zone-name">${z.name}</div><p>${z.what}</p></div>`;
    $('#gap').innerHTML = gapText(d.x, d.y);
    $('#checknote').textContent = d.check ? `Reality check said ${d.check.score}${d.y === d.check.score ? '' : ' (you adjusted it)'}.` : '';
    $('#tryit').innerHTML = `<b>Try this</b><ul>${z.tryit.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`;
    $('#o-sx').textContent = d.x; $('#o-sy').textContent = d.y;
    if (d.after && $('#ashift')) {
      $('#o-ax').textContent = d.after.x; $('#o-ay').textContent = d.after.y;
      const a = ZONES[zoneOf(d.after.x, d.after.y)].name;
      $('#ashift').innerHTML = `Now in <b>${a}</b>. Perceived ${sgn(d.after.x - d.x)}, actual ${sgn(d.after.y - d.y)}.`;
    }
  };
  const bindAfter = () => {
    const ax = $('#ax'), ay = $('#ay');
    if (ax) { ax.oninput = () => { d.after.x = +ax.value; refresh(); }; ay.oninput = () => { d.after.y = +ay.value; refresh(); }; }
    const add = $('#add-after'); if (add) add.onclick = () => { d.after = { x: d.x, y: d.y, t: Date.now() }; $('#after').innerHTML = afterHtml(); bindAfter(); refresh(); };
    const rm = $('#rm-after'); if (rm) rm.onclick = () => { d.after = null; $('#after').innerHTML = afterHtml(); bindAfter(); refresh(); };
  };
  $('#when').onchange = e => { const t = new Date(e.target.value).getTime(); if (Number.isFinite(t)) d.t = Math.min(t, Date.now()); };
  $('#sx').oninput = e => { d.x = +e.target.value; refresh(); };
  $('#sy').oninput = e => { d.y = +e.target.value; refresh(); };
  $('#run-check').onclick = () => { d.note = $('#note').value; openCheckSheet(d, isNew); };
  $('#chips').onclick = e => {
    const b = e.target.closest('[data-tag]'); if (!b) return;
    const t = b.dataset.tag, on = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', String(on));
    d.tags = on ? [...d.tags, t] : d.tags.filter(x => x !== t);
  };
  $('#save').onclick = () => {
    d.note = $('#note').value.trim();
    const clean = sanitise(d);
    const i = state.entries.findIndex(x => x.id === clean.id);
    if (i >= 0) state.entries[i] = clean; else state.entries.push(clean);
    if (!save()) return;
    const k = zoneOf(clean.x, clean.y);
    closeSheet(); renderAll();
    toast(`Logged in ${ZONES[k].name}. ${gapText(clean.x, clean.y).replace(/<\/?b>/g, '')}`);
  };
  const del = $('#del');
  if (del) del.onclick = () => {
    if (del.dataset.armed !== '1') { del.dataset.armed = '1'; del.textContent = 'Tap again to delete'; return; }
    state.entries = state.entries.filter(x => x.id !== d.id); save(); closeSheet(); renderAll(); toast('Deleted.');
  };
  bindAfter(); refresh();
}

/* ---------------- reality check ----------------
   Answer observable questions instead of judging danger mid-emotion.
   score = what is at stake (highest ticked) x how real it is.
   Comforting ticks never lower it; only the facts move it. */
const CHECK = {
  danger: [
    ['d_hurt', 'Someone is hurting me, or threatening to hurt me'],
    ['d_place', 'Where I am is physically unsafe (fire, flooding, a damaged building, a dangerous road)'],
    ['d_body', 'I have a physical symptom that is severe, new or getting worse (chest pain, trouble breathing, fainting, heavy bleeding)'],
    ['d_other', 'Someone with me is hurt or in danger'],
    ['d_self', 'I am thinking about hurting myself or ending my life']
  ],
  stakes: [
    ['st_phys', 'My physical safety or health, or having a roof and food', 100],
    ['st_money', 'Serious money loss, or my income or job', 70],
    ['st_psych', 'My psychological safety: a hostile or demeaning comment, being singled out, being undermined', 65],
    ['st_things', 'Something valuable I have to replace or recover (phone, documents, accounts, belongings)', 60],
    ['st_rel', 'A relationship I rely on', 50],
    ['st_social', 'Mostly embarrassment, awkwardness or disapproval', 25]
  ],
  reality: [
    ['r_fact', 'It has already happened, or is happening now. I can point to it.', 50],
    ['r_direct', 'I have direct evidence: something I actually saw, heard, or was told by the person involved.', 20],
    ['r_ongoing', 'It is still unresolved, or could realistically happen (again) in the next 48 hours.', 15],
    ['r_confirm', 'A calm, knowledgeable person (doctor, colleague, official, trusted friend) agrees it is real.', 10],
    ['r_past', 'Something like this has really harmed me or someone I know before.', 5]
  ],
  spiral: [
    ['s_feel', 'My evidence is mostly a feeling or body sensation ("something is off")'],
    ['s_mind', 'I am guessing what someone thinks or feels about me'],
    ['s_wait', 'I am waiting on information I do not have yet (a reply, results, a decision)'],
    ['s_social', 'It is mostly about being judged, rejected, embarrassed or failing'],
    ['s_body', 'I am tired, hungry, short on sleep or overloaded today'],
    ['s_chain', 'My thoughts are "what if" chains, each one worse than the last'],
    ['s_before', 'I have felt this exact fear before and it turned out fine'],
    ['s_cope', 'Even if it happened, I would be physically safe and could cope or ask for help']
  ]
};
const HANDLE_TIPS = {
  st_money: 'List what is at risk and take the one step that protects it most.',
  st_psych: 'Stick to the facts. Decide: address it, document it, or let it go. Take three slow breaths before your next interaction.',
  st_things: 'Do the steps in your control (cards, accounts, reports), note what you did, and set a date to follow up.',
  st_rel: 'Pick one conversation to have, and when.'
};

function checkResult(ids) {
  const has = id => ids.has(id);
  const danger = CHECK.danger.some(([id]) => has(id));
  const ticked = CHECK.stakes.filter(([id]) => has(id));
  const stakes = ticked.length ? Math.max(...ticked.map(x => x[2])) : 0;
  const reality = Math.max(10, Math.min(100, CHECK.reality.reduce((a, [id, , w]) => a + (has(id) ? w : 0), 0)));
  let score = stakes ? Math.round(stakes * reality / 100) : 5;
  score = Math.max(5, score);
  if (danger) score = Math.max(score, 85);
  const spiralN = CHECK.spiral.filter(([id]) => has(id)).length;
  const band = danger ? 'danger' : score >= 75 ? 'urgent' : score >= 50 ? 'real' : score >= 25 ? 'some' : 'low';
  const noStakes = !stakes && CHECK.reality.some(([id]) => has(id));
  const tips = ticked.map(x => HANDLE_TIPS[x[0]]).filter(Boolean).slice(0, 2);
  return { danger, score, spiralN, band, stakes, reality, noStakes, tips };
}

function openCheckSheet(d, isNew) {
  const ids = new Set(d.check ? d.check.ids : []);
  const group = (title, hint, items) => `<div class="card chk"><h3>${title}</h3><p class="note-small">${hint}</p>` +
    items.map(([id, label]) => `<label class="cb"><input type="checkbox" data-id="${id}" ${ids.has(id) ? 'checked' : ''}><span>${esc(label)}</span></label>`).join('') + `</div>`;

  openSheet(`<div class="sheet-head"><h2 id="sheet-title">Reality check</h2><button class="icon-btn" data-close aria-label="Close">✕</button></div>
    <p class="note-small" style="margin-bottom:12px">Take one slow breath. Tick only what is true, not what you are afraid might be true. You do not have to judge the danger. Your answers do it.</p>
    ${group('1. Is anything dangerous happening right now?', 'Tick any that are true.', CHECK.danger)}
    <div id="chk-danger"></div>
    ${group('2. What is at stake?', 'Tick everything that applies. The biggest one counts.', CHECK.stakes)}
    ${group('3. How real is it?', 'Tick any that are true. Things that already happened count.', CHECK.reality)}
    ${group('4. Is the spiral talking?', 'Tick any that fit.', CHECK.spiral)}
    <div id="chk-result"></div>
    <div class="actions sticky"><button class="btn" id="chk-back" type="button">Back</button><button class="btn primary" id="chk-use" type="button"></button></div>`);

  const update = () => {
    const r = checkResult(ids);
    const self = ids.has('d_self');
    const others = ['d_hurt', 'd_place', 'd_body', 'd_other'].some(i => ids.has(i));
    $('#chk-danger').innerHTML = r.danger ? `<div class="result danger" role="alert"><h3>Treat this as real. Get help now.</h3>
      ${others ? `<p>Call <a href="tel:112"><b>112</b></a>, India’s emergency number for police, fire and ambulance. Elsewhere, call your local emergency number.</p>` : ''}
      ${self ? `<p>You do not have to carry this alone. Call <a href="tel:14416"><b>14416</b></a> (Tele-MANAS, free, 24/7, many languages) and tell someone near you right now.</p>` : ''}
      ${ids.has('d_body') ? `<p class="note-small">Panic can feel like this too. If you cannot tell the difference, treat it as real and get checked.</p>` : ''}</div>` : '';
    $('#chk-use').textContent = `Use ${r.score} as actual threat`;
    $('#chk-use').disabled = ids.size === 0;
    if (ids.size === 0) { $('#chk-result').innerHTML = `<div class="result"><p class="note-small">Tick what is true and your result shows up here.</p></div>`; return; }
    const msg = {
      danger: ['Treat this as real', 'You ticked something that needs action now, not more thinking.'],
      urgent: ['Serious. Act on it now.', 'This is real and the stakes are high. Take the first protective step, and ask for help if it is bigger than you.'],
      real: ['Real, but not an emergency. Handle it.', 'This is a genuine problem, not a false alarm. It deserves a calm, practical response, not a panic one. Your alarm only needs to be about this big, even if your body is louder.'],
      some: ['Some real risk, not an emergency.', 'Is there one small check or step that would settle it?'],
      low: ['Low actual threat to safety.', 'The evidence is thinner than the alarm. The feeling is real; on these answers, the danger is low.']
    }[r.band];
    let extra = '';
    if (r.tips.length && ['some', 'real', 'urgent'].includes(r.band)) extra += `<p><b>To handle it:</b></p><ul>${r.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`;
    if (r.noStakes) extra += `<p>Nothing you ticked is actually at stake, so the score stays low.</p>`;
    if (r.spiralN >= 3) extra += `<p><b>${r.spiralN} spiral signs ticked.</b> Part of this is probably the spiral talking, even if the problem is real.</p>`;
    else if (r.spiralN) extra += `<p>${r.spiralN} spiral sign${r.spiralN > 1 ? 's' : ''} ticked.</p>`;
    $('#chk-result').innerHTML = `<div class="result ${r.band}"><h3>${msg[0]}</h3><p>${msg[1]}</p>${extra}
      <p class="note-small">What is at stake ${r.stakes} × how real ${r.reality}% = ${r.score}. Ticking comforting items never lowers the score. This is a rough guide, not a diagnosis. If something still feels seriously wrong, ask a real person.</p></div>`;
  };
  $$('.cb input').forEach(i => { i.onchange = () => { if (i.checked) ids.add(i.dataset.id); else ids.delete(i.dataset.id); update(); }; });
  $('#chk-back').onclick = () => openEntrySheet(d, isNew);
  $('#chk-use').onclick = () => {
    const r = checkResult(ids);
    d.y = r.score; d.check = { ids: [...ids], score: r.score };
    openEntrySheet(d, isNew);
  };
  update();
}

function openZonesSheet() {
  openSheet(`<div class="sheet-head"><h2 id="sheet-title">The four zones</h2><button class="icon-btn" data-close aria-label="Close">✕</button></div>
    <p class="note-small" style="margin-bottom:12px">The map is a signal-detection grid: your alarm (how dangerous it feels) against reality (how dangerous it is). Every thought lands as a hit, a false alarm, a miss or a correct rejection.</p>` +
    ['spiral', 'signal', 'blind', 'settled'].map(k => { const z = ZONES[k]; return `<div class="card zcard"><div class="head">${markerSvg(k, 30)}<div><div class="zone-name" style="font-family:var(--serif);font-size:1.15rem;font-weight:600">${z.name}</div><div class="sdt">${z.sdt}</div></div></div>
      <p><b>${z.what}</b></p><p>${z.psych}</p><ul>${z.tryit.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>`; }).join('') +
    `<p class="note-small">This is a self-reflection tool, not a diagnosis or therapy. If spiralling is taking over your days, a therapist can help.</p>`);
}

let deferredInstall = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; });
function openDataSheet() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const install = standalone ? '<p>Installed ✓</p>'
    : deferredInstall ? '<button class="btn primary" id="install" type="button">Install on this device</button>'
    : `<p>${ios ? 'On iPhone: Share → Add to Home Screen.' : 'On Android Chrome: ⋮ menu → Install app (or Add to Home screen).'}</p>`;
  openSheet(`<div class="sheet-head"><h2 id="sheet-title">Data and app</h2><button class="icon-btn" data-close aria-label="Close">✕</button></div>
    <div class="datalist">
      <div class="card"><h3>Install</h3>${install}</div>
      <div class="card"><h3>Backup</h3><p>${state.entries.length} moment${state.entries.length === 1 ? '' : 's'} stored on this device only. Export a backup now and then, especially before changing phones or clearing browser data.</p>
        <div class="actions"><button class="btn" id="export" type="button">Export JSON</button><button class="btn" id="import" type="button">Import JSON</button></div>
        <input id="file" type="file" accept="application/json,.json" hidden></div>
      <div class="card"><h3>Delete everything</h3><p>Wipes all plots from this device.</p>
        <div class="actions"><button class="btn danger" id="wipe" type="button">Delete all data</button></div></div>
    </div>`);
  const inst = $('#install');
  if (inst) inst.onclick = async () => { deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; closeSheet(); };
  $('#export').onclick = () => {
    const blob = new Blob([JSON.stringify({ app: 'spiralling', version: 1, exported: new Date().toISOString(), entries: state.entries }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `spiralling-backup-${new Date().toISOString().slice(0, 10)}.json`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  $('#import').onclick = () => $('#file').click();
  $('#file').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const raw = JSON.parse(await f.text());
      const incoming = (Array.isArray(raw) ? raw : raw.entries || []).map(sanitise).filter(Boolean);
      const have = new Set(state.entries.map(x => x.id));
      const fresh = incoming.filter(x => !have.has(x.id));
      state.entries.push(...fresh); save(); closeSheet(); renderAll();
      toast(`Imported ${fresh.length} new moment${fresh.length === 1 ? '' : 's'}.`);
    } catch (_) { toast('That file did not look like a Spiralling backup.'); }
  };
  const wipe = $('#wipe');
  wipe.onclick = () => {
    if (wipe.dataset.armed !== '1') { wipe.dataset.armed = '1'; wipe.textContent = 'Tap again to delete everything'; return; }
    state.entries = []; save(); closeSheet(); renderAll(); toast('All data deleted.');
  };
}

/* ---------------- shell ---------------- */
let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3800);
}
function renderAll() { renderRange(); drawPlot(); renderHome(); renderJournal(); updateReadout(); }
function setTab(t) {
  state.tab = t; document.body.dataset.tab = t;
  $$('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
  window.scrollTo({ top: 0 });
}

function demoData() {
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const notes = ['They have not replied. They must be angry.', 'What if the presentation goes badly?', 'That noise outside. Is someone there?', 'I said something weird in the meeting.', 'Chest feels tight, must be something serious.', 'Everyone saw me mess up.', 'Rent is due and I might not manage.', 'Forgot to lock the door?', 'Did I leave the stove on?'];
  const out = [];
  for (let i = 0; i < 30; i++) {
    const r = rnd(); let x, y;
    if (r < .6) { x = 55 + rnd() * 40; y = 5 + rnd() * 38; }
    else if (r < .78) { x = 8 + rnd() * 35; y = 6 + rnd() * 36; }
    else if (r < .9) { x = 58 + rnd() * 35; y = 58 + rnd() * 35; }
    else { x = 8 + rnd() * 35; y = 58 + rnd() * 30; }
    const e = { id: 'd' + i, t: Date.now() - Math.floor(rnd() * 28 * DAY) - Math.floor(rnd() * 8) * 3600e3, x: Math.round(x), y: Math.round(y), note: rnd() > .35 ? notes[Math.floor(rnd() * notes.length)] : '', tags: [TAGS[Math.floor(rnd() * 5)]], after: null };
    if (x > 55 && y < 45 && rnd() > .55) e.after = { x: Math.round(x - 20 - rnd() * 25), y: Math.round(y + rnd() * 6), t: e.t + 3600e3 };
    out.push(e);
  }
  return out;
}

function init() {
  load();
  if (state.demo) { state.entries = demoData(); $('#demo-banner').hidden = false; }
  renderLegend(); bindMap(); renderAll();

  document.addEventListener('click', e => {
    const t = e.target;
    const tab = t.closest('.tab'); if (tab) return setTab(tab.dataset.tab);
    const r = t.closest('[data-range]'); if (r) { state.ui.range = r.dataset.range; saveUi(); return renderAll(); }
    const op = t.closest('[data-open]'); if (op) return openEntrySheet(state.entries.find(x => x.id === op.dataset.open), false);
    if (t.closest('[data-close]') || t.id === 'sheet-backdrop') return closeSheet();
  });
  $('#fab').onclick = () => openEntrySheet({ id: uid(), t: Date.now(), x: 50, y: 50, note: '', tags: [], after: null }, true);
  $('#btn-zones').onclick = openZonesSheet;
  $('#btn-data').onclick = openDataSheet;
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });

  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (_) {}
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
init();
})();
