import { EXERCISES, BY_ID, exInfo, zoneName } from './library.js';
import {
  DEFAULT_SETTINGS, generateWorkout, buildExercise, buildIndex, swapCandidates, estimateSeconds, workoutCalories,
  weeklyCounts, summarizeWorkoutStats, localDayKey, fmtDur, parseDur, fmtNum, DAY, nextPrescription, findPRs, SLED_SETTINGS,
} from './engine.js';
import { parseFitbodCSV } from './csv.js';
import { PROGRAM, nextProgramDay, buildProgramDay, swapInProgram, programAlternatives } from './program.js';
import { buildShareText, dayLabel, setsText } from './share.js';
import * as store from './store.js';
import { formatActivityDuration, ACTIVITY_TYPES, ACTIVITY_ICONS, validateActivityForm, formFromActivity, normalizeActivity, sortActivitiesNewest, buildActivityShareText } from './activities.js';
import { createCloud } from './cloud.js';

let S = store.load();
const ui = { tab: 'home', histEx: null, seedTried: false, noteOpen: new Set() };
const now = () => (typeof window !== 'undefined' && window.__now ? new Date(window.__now) : new Date());
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const persist = () => { store.save(S); if (cloud) cloud.changed(); };
let cloud = null; // cloud sync controller (created at boot; optional, FitMax works fully without it)
const EMPH = { push: 'Push focus', pull: 'Pull focus', legs: 'Leg focus' };
const CHOICE_LABEL = { deadlift: 'Deadlift', finisher: 'Finisher', cardio: 'Cardio' };
const isProgram = p => p && p.mode === 'program';

// ------------------------------------------------------------------ plan
function planSig() {
  const s = S.settings;
  return [S.workouts.length, s.bodyWeightLb, s.targetMinutes, s.assertive, s.restScale, s.walkEnabled, s.walkSpeed, s.walkIncline, s.startBoost, s.planMode,
    (s.excluded || []).join(','), S.planSeed, JSON.stringify(S.programPrefs || {}), S.programSel || ''].join('|');
}
function ensurePlan() {
  const key = localDayKey(now());
  if (S.plan && S.plan.dateKey === key && S.plan.sig === planSig()) return S.plan;
  let g;
  if (S.settings.planMode === 'auto') g = generateWorkout({ workouts: S.workouts, settings: S.settings, now: now(), seed: S.planSeed });
  else {
    const day = S.programSel || nextProgramDay(S.workouts);
    g = buildProgramDay(day, { workouts: S.workouts, settings: S.settings, now: now(), prefs: S.programPrefs || {} });
  }
  S.plan = { ...g, dateKey: key, sig: planSig() };
  persist();
  return S.plan;
}
const cur = () => S.active || S.plan;
function groupsOf(exs) {
  const out = [];
  exs.forEach((ex, e) => {
    if (ex.block) { let g = out.find(x => x.block === ex.block); if (!g) { g = { block: ex.block, items: [] }; out.push(g); } g.items.push({ ex, e }); }
    else out.push({ block: null, items: [{ ex, e }] });
  });
  return out;
}
function nextUndone(A) {
  for (const g of groupsOf(A.exercises)) {
    if (g.items.length > 1) {
      const rounds = Math.max(...g.items.map(i => i.ex.sets.length));
      for (let r = 0; r < rounds; r++) for (const it of g.items) if (it.ex.sets[r] && !it.ex.sets[r].done) return it.e + ':' + r;
    } else { const it = g.items[0]; const r = it.ex.sets.findIndex(s => !s.done); if (r >= 0) return it.e + ':' + r; }
  }
  return null;
}
const focusLabel = w => w.program ? (PROGRAM.days[w.program.day] || {}).title || 'Program' : (EMPH[w.emphasis] || 'Full body');

// ------------------------------------------------------------------ formatting
const perHand = info => info.equip === 'dumbbell' && !info.single;
function rx(ex) {
  const info = exInfo(ex.exId, ex.name);
  const s = ex.sets[0]; if (!s) return '';
  const n = ex.sets.length;
  switch (info.kind) {
    case 'walk': return `${fmtDur(s.duration)} · ${fmtNum(s.speed || 3)} mph · ${fmtNum(s.incline || 0)}%`;
    case 'cardio': return `${fmtDur(s.duration)}` + (s.level ? ` · level ${fmtNum(s.level)}` : '');
    case 'timed': return `${n} × ${fmtDur(s.duration)}` + (s.weight ? ` · ${fmtNum(s.weight)} lb` : '');
    case 'carry': return `${n} × ${fmtNum(s.distance)} yd · ${fmtNum(s.weight)} lb/hand`;
    case 'sled': return `${n} pushes · ${s.setting || 'Medium'}`;
  }
  if (ex.max || (s.target && s.target.max)) return `${n} × max reps` + (s.reps ? ` · beat ${s.reps}` : '');
  const u = info.repLabel ? ' ' + info.repLabel : '';
  return `${n} × ${s.reps}${u}` + (s.weight ? ` · ${fmtNum(s.weight)} lb${perHand(info) ? '/hand' : ''}` : (info.kind === 'bw' ? ' · BW' : ''));
}
function badge(ex) {
  const s0 = ex.sets[0]; const w = s0 && (s0.target && s0.target.weight !== undefined ? s0.target.weight : s0.weight);
  switch (ex.note) {
    case 'up': { const d = (w || 0) - (ex.lastWeight || 0); return `<span class="badge b-up">▲ ${d > 0 ? '+' + fmtNum(d) + ' lb' : 'harder'}</span>`; }
    case 'reps': return '<span class="badge b-reps">▲ more</span>';
    case 'deload': return '<span class="badge b-deload">↓ deload</span>';
    case 'return': return '<span class="badge b-deload">↓ ease back</span>';
    case 'start': return '<span class="badge b-new">program start</span>';
    case 'max': return '<span class="badge b-reps">max effort</span>';
    case 'new': return '<span class="badge b-new">new</span>';
    default: return '';
  }
}
const equipLabel = id => { const e = BY_ID[id]; return e ? e.equip : ''; };
const lbl = l => l ? `<span class="lbl">${esc(l)}</span>` : '';

// ------------------------------------------------------------------ audio / wake lock
let actx = null, wakeLock = null;
function unlockAudio() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) { } }
function beep(n = 1) {
  if (S.settings.vibrate && navigator.vibrate) navigator.vibrate(n > 1 ? [200, 100, 200] : 200);
  if (!S.settings.sound || !actx) return;
  for (let i = 0; i < n; i++) {
    const o = actx.createOscillator(), g = actx.createGain();
    o.frequency.value = 880; o.connect(g); g.connect(actx.destination);
    const t = actx.currentTime + i * 0.25; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.start(t); o.stop(t + 0.2);
  }
}
async function keepAwake(on) {
  try {
    if (on) {
      if (!('wakeLock' in navigator)) return;
      const lock = await navigator.wakeLock.request('screen');
      wakeLock = lock;
      lock.addEventListener('release', () => {
        if (wakeLock === lock) wakeLock = null;
        if (S.active && document.visibilityState === 'visible') keepAwake(true);
      });
    } else if (wakeLock) {
      const l = wakeLock; wakeLock = null; // clear first so the release handler does not re-acquire
      await l.release();
    }
  } catch (e) { }
}
function onVisible() { if (document.visibilityState === 'visible' && S.active) keepAwake(true); tick(); }
document.addEventListener('visibilitychange', onVisible);
window.addEventListener('pageshow', () => { if (S.active) keepAwake(true); });

// ------------------------------------------------------------------ toast / sheet
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), 3500); }
function sheet(html) { const s = $('#sheet'); s.innerHTML = `<div class="box">${html}</div>`; s.classList.remove('hidden'); }
function closeSheet() { $('#sheet').classList.add('hidden'); $('#sheet').innerHTML = ''; }

// ------------------------------------------------------------------ body weight
function weightLogSorted() { return [...(S.weightLog || [])].sort((a, b) => new Date(a.date) - new Date(b.date)); }
function logWeight(lb) {
  lb = Math.round(lb * 10) / 10;
  if (!(lb >= 80 && lb <= 500)) { toast('Enter a weight between 80 and 500 lb.'); return false; }
  const key = localDayKey(now());
  S.weightLog = (S.weightLog || []).filter(x => localDayKey(x.date) !== key);
  S.weightLog.push({ date: now().toISOString(), lb });
  S.settings.bodyWeightLb = lb;                       // calories always use the latest logged weight
  if (ui.tab === 'summary') { const w = S.workouts.find(x => x.id === S.summaryId); if (w) w.calories = workoutCalories(w, S.settings); }
  persist(); toast(`Logged ${fmtNum(lb)} lb`); render();
  return true;
}
function weightChart() {
  const log = weightLogSorted(); const lo = S.settings.goalLowLb, hi = S.settings.goalHighLb;
  if (log.length < 2) return `<div class="empty">${log.length ? 'One weigh-in so far — log again to see a trend.' : 'Log your weight to start a trend.'}</div>`;
  const W = 340, H = 160, P = 30;
  const ts = log.map(p => new Date(p.date).getTime()), ys = log.map(p => p.lb);
  const y0 = Math.min(...ys, lo) - 1, y1 = Math.max(...ys, hi) + 1, x0 = Math.min(...ts), x1 = Math.max(...ts);
  const X = t => P + (t - x0) / ((x1 - x0) || 1) * (W - P * 1.4), Y = y => H - 22 - (y - y0) / ((y1 - y0) || 1) * (H - 40);
  const trend = log.map((p, i) => { const sl = log.slice(Math.max(0, i - 4), i + 1); return { t: new Date(p.date).getTime(), y: sl.reduce((a, b) => a + b.lb, 0) / sl.length }; });
  const path = (pts) => pts.map((p, i) => (i ? 'L' : 'M') + X(p.t).toFixed(1) + ' ' + Y(p.y).toFixed(1)).join(' ');
  const d = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="body weight trend" id="wsvg">
    <rect x="${P}" y="${Y(hi).toFixed(1)}" width="${W - P * 1.4}" height="${(Y(lo) - Y(hi)).toFixed(1)}" fill="var(--ok)" opacity=".18"/>
    <text x="${W - 78}" y="${(Y(hi) - 3).toFixed(1)}" style="fill:var(--ok)">goal ${fmtNum(lo)}–${fmtNum(hi)}</text>
    <path d="${path(log.map(p => ({ t: new Date(p.date).getTime(), y: p.lb })))}" fill="none" stroke="var(--accent)" stroke-width="2" opacity=".6"/>
    <path d="${path(trend)}" fill="none" stroke="var(--accent2)" stroke-width="3" stroke-dasharray="6 4" stroke-linejoin="round"/>
    ${log.map(p => `<circle cx="${X(new Date(p.date).getTime()).toFixed(1)}" cy="${Y(p.lb).toFixed(1)}" r="3" fill="var(--accent2)"/>`).join('')}
    <text x="2" y="${Y(Math.max(...ys)) + 3}">${fmtNum(Math.max(...ys))}</text><text x="2" y="${Y(Math.min(...ys)) + 3}">${fmtNum(Math.min(...ys))}</text>
    <text x="${P}" y="${H - 4}">${d(x0)}</text><text x="${W - 50}" y="${H - 4}">${d(x1)}</text></svg>`;
}
function weightCard() {
  const log = weightLogSorted(), latest = log.length ? log[log.length - 1] : null;
  const first = log[0]; const hi = S.settings.goalHighLb;
  const cur = latest ? latest.lb : S.settings.bodyWeightLb;
  const toGoal = cur - hi;
  return `<div class="card" id="weightCard"><div class="row spread"><b>Body weight</b><span class="sub">goal ${fmtNum(S.settings.goalLowLb)}–${fmtNum(hi)} lb</span></div>
    <div class="row" style="margin-top:8px"><div style="font-size:30px;font-weight:800" id="wNow">${fmtNum(cur)}</div><span class="sub">lb${latest ? '' : ' (from settings)'}</span>
    <span class="sub" style="margin-left:auto;text-align:right">${first && latest && first !== latest ? `${latest.lb - first.lb > 0 ? '+' : ''}${fmtNum(Math.round((latest.lb - first.lb) * 10) / 10)} since ${new Date(first.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}<br>` : ''}${toGoal > 0 ? fmtNum(Math.round(toGoal * 10) / 10) + ' lb to goal' : 'at goal 🎯'}</span></div>
    <div id="wchart" style="margin-top:6px">${weightChart()}</div>
    <div class="row" style="margin-top:8px"><input class="inp" id="wlInput" type="number" inputmode="decimal" step="0.1" placeholder="Today's weight (lb)" value="" style="text-align:left"><button class="btn-primary" data-act="logweight" id="wlBtn">Log</button></div></div>`;
}

// ------------------------------------------------------------------ views
function tabsHtml() {
  const t = [['home', '⌂', 'Today'], ...(S.active ? [['workout', '🏋', 'Workout']] : []), ['history', '▤', 'History'], ['activities', '⛰', 'Activities'], ['settings', '⚙', 'Settings']];
  return t.map(([id, g, l]) => `<button data-act="tab" data-v="${id}" class="${ui.tab === id ? 'on' : ''}"><span class="g">${g}</span>${l}</button>`).join('');
}

function previewRow(ex, e, canSwap) {
  return `<div class="pv">${lbl(ex.label)}<div class="n"><b>${esc(ex.name)}</b><span class="sub">${esc(equipLabel(ex.exId))}${ex.last ? ' · last ' + esc(ex.last) : ''}</span></div>
    <div class="rx">${esc(rx(ex))}<br>${badge(ex)}</div>${canSwap ? `<button class="ico" data-act="swap" data-e="${e}" aria-label="Swap exercise">⇄</button>` : ''}</div>`;
}
function zoneLabel(ex) { return ex.zoneName || zoneName(ex.zone) || ''; }
function previewHtml(plan, canSwap) {
  const groups = groupsOf(plan.exercises);
  let html = '<div class="card" id="preview">', lastZone = null;
  for (const g of groups) {
    const z = zoneLabel(g.items[0].ex);
    if (z && z !== lastZone) { html += `<div class="zhead" data-zone="${esc(g.items[0].ex.zone || '')}">${esc(z)}</div>`; lastZone = z; }
    const rows = g.items.map(it => previewRow(it.ex, it.e, canSwap)).join('');
    html += g.items.length > 1 ? `<div class="sgroup"><div class="sub sghead">Superset ${esc(g.block)} · alternate ${g.items.map(i => i.ex.label).join(' ↔ ')} · ${g.items[0].ex.sets.length} rounds · rest ~${g.items[0].ex.blockRest}s</div>${rows}</div>` : rows;
  }
  return html + '</div>';
}

function viewHome() {
  const plan = ensurePlan();
  const d = now();
  const est = Math.round(estimateSeconds(plan.exercises, S.settings) / 60);
  const week = weeklyCounts(S.workouts, d, 1)[0].count;
  const prog = isProgram(plan);
  let h = `<div class="sub">${d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}${prog ? ' · Program' : ' · Auto'}</div>`;
  h += prog ? `<h1 id="dayTitle">${esc(plan.title)}</h1><div class="sub">${esc(plan.focus)}</div>` : `<h1>Today's workout</h1>`;
  if (!S.seeded && S.workouts.length === 0) {
    h += `<div class="banner"><b>Import your Fitbod history</b><div class="sub">Charts and the "max reps" dip target use it. Program weights stay exactly as written.</div>
      <div class="row" style="margin-top:10px">${S.seedAvailable === false ? '' : '<button class="btn-primary" data-act="seed">Import bundled history</button>'}<button class="${S.seedAvailable === false ? 'btn-primary' : ''}" data-act="pick-csv">Choose Fitbod CSV…</button></div></div>`;
  }
  if (S.active) h += `<button class="btn-primary start" data-act="tab" data-v="workout">Resume Workout</button><div class="sub" style="text-align:center">In progress · <span class="clockmini"></span></div>`;
  else h += `<button class="btn-primary start" data-act="start" id="startBtn">Start Workout</button>`;
  if (prog) {
    const next = nextProgramDay(S.workouts);
    const seq = ['A', 'B', 'C'].map(x => `<button class="daychip ${plan.day === x ? 'on' : ''}" data-act="day" data-v="${x}" aria-label="Day ${x}">${x}${next === x ? '<i>next</i>' : ''}</button>`).join('');
    h += `<div class="chips"><span class="chip em">${plan.day === next ? 'Up next in rotation' : plan.day === 'D' ? 'Optional cardio' : 'Switched day'}</span><span class="chip">~${est} min</span><span class="chip">${plan.exercises.length} exercises</span><span class="chip">${week} this week</span></div>
      <div class="row spread" style="margin:6px 0"><div class="daychips" id="days">${seq}<button class="daychip wide ${plan.day === 'D' ? 'on' : ''}" data-act="day" data-v="D" aria-label="Day 4 cardio">Day 4 · cardio</button></div></div>
      <div class="sub" style="margin-bottom:6px">Rotation A → B → C → A. Day 4 cardio is optional and doesn't move the rotation.</div>`;
    for (const c of plan.choices || []) h += `<div class="choice"><span class="sub">${CHOICE_LABEL[c.key.split('.')[1]] || 'Choose'}</span><div class="seg" data-choice="${esc(c.key)}">${c.options.map(o => `<button class="${o.id === c.selected ? 'on' : ''}" data-act="choose" data-key="${esc(c.key)}" data-id="${o.id}">${esc(o.label)}</button>`).join('')}</div></div>`;
  } else {
    h += `<div class="chips"><span class="chip em">Full body · ${EMPH[plan.emphasis]}</span><span class="chip">~${est} min</span><span class="chip">${plan.exercises.length} exercises</span><span class="chip">${week} this week</span></div>`;
  }
  h += previewHtml(plan, !S.active);
  if (!S.active && !prog) h += `<div class="row"><button class="btn-ghost" data-act="shuffle">↻ Different workout</button></div>`;
  return h;
}

const noteKey = (e, i) => e + ':' + i;
const cleanNote = v => String(v ?? '').trim();
function setNote(st, v) { const n = cleanNote(v); if (n) st.note = n; else delete st.note; }
/** Note toggle + inline note under a set row. Open when tapped, or while it holds a note. */
function noteBtn(ex, e, i) {
  const st = ex.sets[i], has = !!cleanNote(st.note);
  return `<button class="notebtn${has ? ' has' : ''}" data-act="note" data-e="${e}" data-s="${i}" aria-label="${has ? 'Edit' : 'Add'} note for set ${i + 1}" aria-pressed="${ui.noteOpen.has(noteKey(e, i))}">✎</button>`;
}
function noteLine(ex, e, i) {
  const st = ex.sets[i], k = noteKey(e, i), has = !!cleanNote(st.note);
  if (ui.noteOpen.has(k)) return `<div class="noterow"><textarea class="noteinput" rows="2" maxlength="500" data-note="${k}" data-e="${e}" data-s="${i}" placeholder="How did that set feel? e.g. tough, felt easy, form note…" aria-label="Note for set ${i + 1}">${esc(st.note || '')}</textarea></div>`;
  if (has) return `<button class="noteview" data-act="note" data-e="${e}" data-s="${i}"><span class="ni">✎</span>${esc(st.note)}</button>`;
  return '';
}
function setRow(ex, e, i, nextKey) {
  const info = exInfo(ex.exId, ex.name), st = ex.sets[i];
  const cls = (st.done ? ' done' : '') + (nextKey === e + ':' + i ? ' next' : '');
  const chk = `<button class="chk" data-act="toggle" data-e="${e}" data-s="${i}" aria-label="Complete set ${i + 1}">✓</button>`;
  return setRowHtml(ex, e, i, nextKey, info, st, cls, chk) + noteLine(ex, e, i);
}
function setRowHtml(ex, e, i, nextKey, info, st, cls, chk) {
  const nb = noteBtn(ex, e, i);
  const inp = (f, v, mode = 'decimal', lab = '') => `<div><input class="inp" inputmode="${mode}" data-f="${f}" data-e="${e}" data-s="${i}" value="${esc(v)}" aria-label="${f}">${lab ? `<span class="lab">${lab}</span>` : ''}</div>`;
  const play = `<button class="play" data-act="play" data-e="${e}" data-s="${i}" aria-label="Start timer">▶</button>`;
  switch (info.kind) {
    case 'walk': return `<div class="set walk${cls}"><span class="i">${i + 1}</span>${inp('duration', fmtDur(st.duration), 'numeric', 'min:sec')}${inp('speed', fmtNum(st.speed || 3), 'decimal', 'mph')}${inp('incline', fmtNum(st.incline || 0), 'decimal', 'incline %')}${play}${nb}${chk}</div>`;
    case 'cardio': return `<div class="set bike${cls}"><span class="i">${i + 1}</span>${inp('duration', fmtDur(st.duration), 'numeric', 'min:sec')}${inp('level', fmtNum(st.level || 0), 'decimal', 'level')}${play}${nb}${chk}</div>`;
    case 'timed': return `<div class="set timed${cls}"><span class="i">${i + 1}</span><div class="row" style="gap:6px">${inp('duration', fmtDur(st.duration), 'numeric', 'min:sec')}${info.weighted ? inp('weight', fmtNum(st.weight || 0), 'decimal', 'lb') : ''}</div>${play}${nb}${chk}</div>`;
    case 'carry': return `<div class="set${cls}"><span class="i">${i + 1}</span>${inp('distance', fmtNum(st.distance || 0), 'numeric', 'yards')}<span class="x">×</span>${inp('weight', fmtNum(st.weight || 0), 'decimal', 'lb/hand')}${nb}${chk}</div>`;
    case 'sled': return `<div class="set${cls}"><span class="i">${i + 1}</span><div><button class="inp setbtn" data-act="cycle" data-e="${e}" data-s="${i}" aria-label="Sled setting">${esc(st.setting || 'Medium')}</button><span class="lab">setting (tap)</span></div><span class="x">·</span>${inp('lengths', st.lengths ?? 1, 'numeric', 'lengths')}${nb}${chk}</div>`;
  }
  const wl = info.kind === 'bw' ? 'added lb' : perHand(info) ? 'lb/hand' : 'lb';
  const rl = (ex.max || (st.target && st.target.max)) ? 'reps (max)' : (info.repLabel || 'reps');
  return `<div class="set${cls}"><span class="i">${i + 1}</span>${inp('reps', st.reps ?? 0, 'numeric', rl)}<span class="x">×</span>${inp('weight', fmtNum(st.weight || 0), 'decimal', wl)}${nb}${chk}</div>`;
}

function viewWorkout() {
  const A = S.active;
  if (!A) { ui.tab = 'home'; return viewHome(); }
  const total = A.exercises.reduce((a, e) => a + e.sets.length, 0), done = A.exercises.reduce((a, e) => a + e.sets.filter(s => s.done).length, 0);
  const est = Math.round(estimateSeconds(A.exercises, S.settings) / 60);
  const nk = nextUndone(A);
  let h = `<div class="whead"><div class="row spread"><div><div class="sub">${esc(A.title || EMPH[A.emphasis] || 'Full body')} · ~${est} min plan</div><div class="clock" id="clock">0:00</div></div>
    <button class="btn-primary" data-act="end" id="endBtn">End Workout</button></div><div class="prog"><i id="progbar" style="width:${total ? done / total * 100 : 0}%"></i></div><div class="sub" style="margin-top:4px" id="progtxt">${done} of ${total} sets done</div></div>`;
  let lastZone = null;
  for (const g of groupsOf(A.exercises)) {
    const z = zoneLabel(g.items[0].ex);
    if (z && z !== lastZone) { h += `<div class="zhead" data-zone="${esc(g.items[0].ex.zone || '')}">${esc(z)}</div>`; lastZone = z; }
    if (g.items.length > 1) {
      const rounds = Math.max(...g.items.map(i => i.ex.sets.length));
      h += `<div class="card ex ss" data-block="${esc(g.block)}"><div class="row spread"><div><span class="lbl big">${esc(g.block)}</span> <b>Superset ${esc(g.block)}</b><div class="meta">alternate ${g.items.map(i => i.ex.label).join(' ↔ ')} · rest ${g.items[0].ex.blockRest}s after each round</div></div></div>`;
      for (let r = 0; r < rounds; r++) {
        h += `<div class="round">Round ${r + 1} of ${rounds}</div>`;
        for (const it of g.items) {
          if (!it.ex.sets[r]) continue;
          h += `<div class="mem"><div class="row spread"><div style="min-width:0">${lbl(it.ex.label)} <b>${esc(it.ex.name)}</b>${r === 0 ? `<div class="meta">${esc(rx(it.ex))}${it.ex.last ? ' · last ' + esc(it.ex.last) : ''}</div>` : ''}</div>${r === 0 ? `<div class="row">${badge(it.ex)}<button class="ico" data-act="swap" data-e="${it.e}" aria-label="Swap ${esc(it.ex.name)}">⇄</button></div>` : ''}</div>${setRow(it.ex, it.e, r, nk)}</div>`;
        }
      }
      h += `<div class="links"><button class="link" data-act="addround" data-block="${esc(g.block)}">+ Add round</button><button class="link mute" data-act="rmround" data-block="${esc(g.block)}">− Remove round</button></div></div>`;
    } else {
      const { ex, e } = g.items[0]; const info = exInfo(ex.exId, ex.name);
      h += `<div class="card ex" data-ex="${e}"><div class="row spread"><div style="min-width:0"><h3>${lbl(ex.label)} ${esc(ex.name)}</h3><div class="meta">${esc(equipLabel(ex.exId))}${ex.last ? ' · last ' + esc(ex.last) : ''}</div></div><div class="row">${badge(ex)}<button class="ico" data-act="swap" data-e="${e}" aria-label="Swap exercise">⇄</button></div></div>
      <div class="sets">${ex.sets.map((s, i) => setRow(ex, e, i, nk)).join('')}</div>
      <div class="links">${info.kind === 'walk' || info.kind === 'cardio' ? '' : `<button class="link" data-act="addset" data-e="${e}">+ Add ${info.kind === 'sled' ? 'push' : info.kind === 'carry' ? 'trip' : 'set'}</button>`}${ex.sets.length > 1 ? `<button class="link mute" data-act="rmset" data-e="${e}">− Remove ${info.kind === 'sled' ? 'push' : 'set'}</button>` : ''}</div></div>`;
    }
  }
  h += `<div class="card" id="wnotesCard"><b>Workout notes</b><textarea class="noteinput" id="wnotes" rows="2" maxlength="2000" placeholder="How did the workout feel overall?" aria-label="Workout notes">${esc(A.notes || '')}</textarea></div>`;
  return h;
}

function nextTimeRows(w) {
  let exs;
  if (w.program) {
    const p = buildProgramDay(w.program.day, { workouts: S.workouts, settings: S.settings, now: new Date(now().getTime() + 3 * DAY), prefs: S.programPrefs || {} });
    exs = p.exercises.filter(e => !e.phase);
  } else {
    const idxNow = buildIndex(S.workouts);
    exs = w.exercises.filter(e => !e.phase && BY_ID[e.exId] && BY_ID[e.exId].kind !== 'walk').map(e => {
      const p = nextPrescription(e.exId, idxNow, S.settings, new Date(now().getTime() + 2 * DAY));
      return { exId: e.exId, name: e.name, sets: p.sets, note: p.note, lastWeight: idxNow[e.exId].at(-1).weight };
    });
  }
  return exs.map(ex => `<div class="pv">${lbl(ex.label)}<div class="n"><b>${esc(ex.name)}</b></div><div class="rx">${esc(rx(ex))}<br>${badge(ex)}</div></div>`).join('');
}

/** Read-only list of the set notes saved in a workout. */
function setNotesHtml(w) {
  const rows = [];
  for (const e of w.exercises) e.sets.forEach((st, i) => { if (cleanNote(st.note)) rows.push(`<div class="snrow"><span class="snx">${e.label ? esc(e.label) + ' ' : ''}${esc(e.name)} · set ${i + 1}</span> ${esc(st.note)}</div>`); });
  return rows.length ? `<div class="setnotes"><div class="sub" style="margin-top:8px">Set notes</div>${rows.join('')}</div>` : '';
}

function viewSummary() {
  const w = S.workouts.find(x => x.id === S.summaryId);
  if (!w) { ui.tab = 'home'; return viewHome(); }
  let sets = 0, vol = 0;
  for (const e of w.exercises) for (const s of e.sets) if (!s.warmup) { sets++; vol += (s.reps || 0) * (s.weight || 0); }
  const prs = findPRs(w, S.workouts);
  const log = weightLogSorted(); const todays = log.find(x => localDayKey(x.date) === localDayKey(w.date));
  return `<div class="sub">${esc(dayLabel(w))}</div><h1>Nice work, Jake 💪</h1>
    <div class="big"><div class="stat hero"><b id="sumTime">${fmtDur(w.durationSec)}</b><span>total time at the gym</span></div>
    <div class="stat"><b id="sumCal">${w.calories}</b><span>est. calories burned</span></div>
    <div class="stat"><b>${sets}</b><span>sets completed</span></div>
    <div class="stat"><b>${Math.round(vol).toLocaleString()}</b><span>lb total volume</span></div>
    <div class="stat"><b>${w.program ? (w.program.day === 'D' ? 'Cardio' : 'Day ' + w.program.day) : (EMPH[w.emphasis] || 'Full').split(' ')[0]}</b><span>session</span></div></div>
    <button class="btn-primary start" style="margin-top:0" data-act="share" data-id="${esc(w.id)}" id="shareBtn">⬆ Share with coach</button>
    <div class="card" id="snotesCard"><b>Workout notes</b> <span class="sub">shared with Arnold</span><textarea class="noteinput" id="snotes" data-wid="${esc(w.id)}" rows="2" maxlength="2000" placeholder="How did the workout feel overall?" aria-label="Workout notes">${esc(w.notes || '')}</textarea>
      ${setNotesHtml(w)}</div>
    ${prs.length ? `<div class="card"><b>🏆 New top weights / PRs</b><div class="wl">${prs.map(esc).join('<br>')}</div></div>` : ''}
    <div class="card"><b>Body weight</b> <span class="sub">${todays ? 'logged today' : 'quick log (updates calories)'}</span>
      <div class="row" style="margin-top:8px"><input class="inp" id="wlInput" type="number" inputmode="decimal" step="0.1" placeholder="lb" value="${esc(todays ? todays.lb : '')}" style="text-align:left"><button class="btn-primary" data-act="logweight" id="wlBtn">Log</button></div></div>
    <h2>Next time</h2><div class="card">${nextTimeRows(w)}</div>
    <button class="btn-primary start" data-act="done-summary">Done</button>
    <div class="sub" style="text-align:center">Calories use MET × your ${fmtNum(S.settings.bodyWeightLb)} lb body weight × time.</div>`;
}

function chartSvg(points, unit) {
  if (points.length < 2) return `<div class="empty">Log a couple more sessions to see a chart.</div>`;
  const W = 340, H = 150, P = 28;
  const xs = points.map(p => p.t), ys = points.map(p => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs) || 1, y0 = Math.min(...ys), y1 = Math.max(...ys);
  const yr = (y1 - y0) || 1, xr = (x1 - x0) || 1;
  const X = t => P + (t - x0) / xr * (W - P * 1.4), Y = y => H - P + 4 - (y - y0) / yr * (H - P * 1.6);
  const path = points.map((p, i) => (i ? 'L' : 'M') + X(p.t).toFixed(1) + ' ' + Y(p.y).toFixed(1)).join(' ');
  const d = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="progress chart"><path d="${path}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"/>
    ${points.map(p => `<circle cx="${X(p.t).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="3.5" fill="var(--accent2)"/>`).join('')}
    <text x="4" y="${Y(y1) + 3}">${fmtNum(y1)}</text><text x="4" y="${Y(y0) + 3}">${fmtNum(y0)}</text>
    <text x="${P}" y="${H - 4}">${d(x0)}</text><text x="${W - 50}" y="${H - 4}">${d(x1)}</text></svg><div class="sub" style="text-align:center">${unit}</div>`;
}
function metricFor(info, r) {
  const mx = f => Math.max(0, ...r.sets.map(f));
  switch (info.kind) {
    case 'walk': case 'timed': case 'cardio': return [mx(s => s.duration || 0), 'longest set (seconds)'];
    case 'sled': return [r.sets.length, 'pushes'];
    default: { const w = mx(s => s.weight || 0); return w > 0 ? [w, 'top weight (lb)'] : [mx(s => s.reps || 0), 'best set (reps)']; }
  }
}

function viewHistory() {
  const ws = [...S.workouts].sort((a, b) => new Date(b.date) - new Date(a.date));
  const wk = weeklyCounts(S.workouts, now(), 8);
  const max = Math.max(4, ...wk.map(x => x.count));
  const stats = summarizeWorkoutStats(S.workouts);
  const idx = buildIndex(S.workouts);
  const exIds = Object.keys(idx).sort((a, b) => idx[b].length - idx[a].length);
  if (!ui.histEx || !idx[ui.histEx]) ui.histEx = exIds.find(id => BY_ID[id] && BY_ID[id].kind === 'reps') || exIds[0];
  let h = `<h1>History</h1>${weightCard()}<div class="card"><div class="row spread"><div><b style="font-size:30px" id="weekCount">${wk[wk.length - 1].count}</b> <span class="sub">workouts this week</span></div><div class="sub" style="text-align:right">${stats.count} total<br>${stats.sets.toLocaleString()} sets</div></div>
    <div class="bars">${wk.map(x => `<div><em>${x.count || ''}</em><i style="height:${x.count / max * 100}%"></i><small>${new Date(x.start).toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' })}</small></div>`).join('')}</div></div>`;
  if (exIds.length) {
    const info = exInfo(ui.histEx);
    const m = idx[ui.histEx].map(r => metricFor(info, r));
    const pts = idx[ui.histEx].map((r, i) => ({ t: new Date(r.date).getTime(), y: m[i][0] }));
    h += `<h2>Exercise progress</h2><div class="card"><select class="inp" data-act="histex" id="histSel">${exIds.map(id => `<option value="${esc(id)}" ${id === ui.histEx ? 'selected' : ''}>${esc(exInfo(id, idx[id][0].name).name)} (${idx[id].length})</option>`).join('')}</select><div style="margin-top:10px" id="chart">${chartSvg(pts, m[0][1])}</div></div>`;
  }
  h += `<h2>Workouts</h2><div class="card" id="wlist">${ws.length ? ws.slice(0, 60).map(w => {
    const d = new Date(w.date);
    return `<details class="w"><summary><span><b>${d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</b> <span class="sub">${esc(focusLabel(w))}${w.source === 'fitbod' ? ' · Fitbod' : ''}</span></span><span class="sub">${w.durationEstimated ? '~' : ''}${Math.round(w.durationSec / 60)} min · ${w.calories} kcal</span></summary>
      <div class="wl">${w.exercises.map(e => `<b>${e.label ? esc(e.label) + ' ' : ''}${esc(e.name)}</b> — ${esc(setsText(e))}${e.sets.map((st, i) => cleanNote(st.note) ? `<div class="snrow"><span class="snx">set ${i + 1} note:</span> ${esc(st.note)}</div>` : '').join('')}`).join('<br>')}
      ${cleanNote(w.notes) ? `<div class="wnote"><b>Workout notes:</b> ${esc(w.notes)}</div>` : ''}
      <div class="row" style="margin-top:8px"><button data-act="share" data-id="${esc(w.id)}" class="sharebtn">⬆ Share</button><button class="btn-danger" data-act="delw" data-id="${esc(w.id)}">Delete</button></div></div></details>`;
  }).join('') + (ws.length > 60 ? `<div class="sub" style="padding-top:8px">Showing latest 60 of ${ws.length}.</div>` : '') : '<div class="empty">No workouts yet. Hit Start Workout!</div>'}</div>`;
  const al = sortActivitiesNewest(S.activities || []);
  if (al.length) h += '<h2>Activities</h2><div class="card" id="histActs">' + al.slice(0, 30).map(a => actItemHtml(a, false)).join('') + '<div class="sub" style="padding-top:6px">One-off activities don\'t count toward workout totals or progression. <button class="link" data-act="tab" data-v="activities">Open Activities</button></div></div>';
  return h;
}

function viewSettings() {
  const s = S.settings;
  const num = (k, label, step = 1, suffix = '') => `<div class="f"><label>${label}</label><div class="row"><input class="inp" type="number" inputmode="decimal" step="${step}" data-set="${k}" value="${esc(s[k])}">${suffix ? `<span class="sub">${suffix}</span>` : ''}</div></div>`;
  const sw = (k, label, sub = '') => `<div class="f"><div><div>${label}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div><button class="switch ${s[k] ? 'on' : ''}" data-act="sw" data-k="${k}" aria-label="${label}" aria-pressed="${!!s[k]}"></button></div>`;
  const lastBk = S.lastBackup ? new Date(S.lastBackup).toLocaleDateString() : 'never';
  const auto = s.planMode === 'auto';
  return `<h1>Settings</h1><div class="card"><b>Plan</b><div class="seg" id="modeSeg" style="margin:8px 0"><button class="${!auto ? 'on' : ''}" data-act="mode" data-v="program">Program (A/B/C)</button><button class="${auto ? 'on' : ''}" data-act="mode" data-v="auto">Auto-generate</button></div>
    <div class="sub">${auto ? 'Full-body workouts generated from your history and muscle recovery.' : 'Arnold\'s 3-day rotation with supersets, plus an optional cardio day. Next up: Day ' + nextProgramDay(S.workouts) + '.'}</div></div>
  <div class="card"><b>You</b>${num('bodyWeightLb', 'Body weight', 0.1, 'lb')}${num('goalLowLb', 'Goal weight (low)', 0.5, 'lb')}${num('goalHighLb', 'Goal weight (high)', 0.5, 'lb')}${num('age', 'Age')}${num('heightIn', 'Height', 1, 'in')}<div class="sub">Changing body weight logs it in History. Calories use the latest weight.</div></div>
  <div class="card"><b>Workouts</b>${auto ? `${num('targetMinutes', 'Target length', 1, 'min (30–45)')}
    ${sw('assertive', 'Assertive progression', 'Adds weight a little sooner')}${sw('startBoost', 'Push ~5% past imported weights', 'First auto session after an import')}${sw('walkEnabled', 'Incline treadmill walk')}${num('walkSpeed', 'Walk speed', 0.1, 'mph')}${num('walkIncline', 'Starting incline', 0.5, '%')}` : ''}
    <div class="f"><label>Rest times</label><select class="inp" data-set="restScale"><option value="0.8" ${s.restScale == 0.8 ? 'selected' : ''}>Shorter</option><option value="1" ${s.restScale == 1 ? 'selected' : ''}>Normal</option><option value="1.25" ${s.restScale == 1.25 ? 'selected' : ''}>Longer</option></select></div>
    ${sw('sound', 'Timer beep')}${sw('vibrate', 'Vibrate on timer')}
    ${(s.excluded || []).length ? `<div class="sub" style="margin-top:6px">Hidden exercises: ${(s.excluded).map(id => esc(exInfo(id).name)).join(', ')} <button class="link" data-act="unhide">Show all</button></div>` : ''}</div>
  <div class="card"><b>Color theme</b><div class="sub">Neon Night is the default. Sunset Glass and Bold Blocks stay available here.</div>
    <div class="themegrid" id="themeGrid">${THEMES.map(t => `<button class="themeopt ${currentTheme() === t.id ? 'on' : ''}" data-act="theme" data-v="${t.id}"><span class="swatches">${t.sw.map(c => `<i style="background:${c}"></i>`).join('')}</span><b>${t.name}</b></button>`).join('')}</div></div>
  ${cloudCardHtml()}
  <div class="card"><b>Data</b><div class="sub">Saved on this device${cloud && cloud.signedIn ? ' and synced to your cloud account' : ''}. Last backup: ${lastBk}</div>
    <div class="row" style="flex-wrap:wrap;margin-top:10px"><button data-act="pick-csv" id="importCsvBtn">Import Fitbod CSV</button><button data-act="export">Export backup</button><button data-act="pick-json">Restore backup</button>${S.seedAvailable === false ? '' : '<button data-act="seed">Re-import bundled history</button>'}</div>
    ${lastImport ? `<div class="sub importres ${lastImport.ok ? '' : 'cloud-err'}" id="importResult" style="margin-top:10px">${esc(lastImport.msg)}</div>` : ''}
    <div style="margin-top:14px"><button class="btn-danger" data-act="reset">Erase all data</button></div></div>
  <div class="sub" style="text-align:center">FitMax · ${S.workouts.length} workouts stored</div>`;
}


// ------------------------------------------------------------------ activities (one-off non-gym sessions)
const acts = () => Array.isArray(S.activities) ? S.activities : (S.activities = []);
/** Move any activity rows that an older app version stored among workouts into S.activities. */
function adoptActivities() {
  if (!Array.isArray(S.activities)) S.activities = [];
  const stray = (S.workouts || []).filter(w => w && (w.source === 'activity' || w.kind === 'activity'));
  if (stray.length) {
    S.workouts = S.workouts.filter(w => !(w && (w.source === 'activity' || w.kind === 'activity')));
    for (const w of stray) if (!S.activities.some(a => a.id === w.id)) S.activities.push(normalizeActivity(w.activity && typeof w.activity === 'object' ? { ...w.activity, id: w.id, notes: w.notes } : w));
  }
  S.activities = S.activities.map(normalizeActivity);
}
const blankActForm = () => ({ type: '', name: '', day: localDayKey(now()), durationMin: '', hours: '', minutes: '', calories: '', avgHr: '', effort: '', notes: '' });
function actForm() { if (!ui.actForm) ui.actForm = blankActForm(); return ui.actForm; }
const actIcon = a => ACTIVITY_ICONS[a.type] || '🏅';
function actDateLabel(a) { return new Date(a.day + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }); }
function actStats(a) {
  const b = [];
  if (a.durationMin != null) b.push(formatActivityDuration(a.durationMin));
  if (a.calories != null) b.push(fmtNum(a.calories) + ' kcal');
  if (a.avgHr != null) b.push('♥ ' + fmtNum(a.avgHr) + ' bpm');
  if (a.effort != null) b.push('effort ' + a.effort + '/10');
  return b.join(' · ');
}
function actFormHtml() {
  const f = actForm(), err = ui.actErrors || {}, editing = !!ui.actEditId;
  const num = (k, label, mode, ph, opt = '') => '<label class="actf"><span>' + label + (opt ? ' <i>' + opt + '</i>' : '') + '</span><input class="inp actinp" id="act-' + k + '" data-actf="' + k + '" type="text" inputmode="' + mode + '" autocomplete="off" placeholder="' + ph + '" value="' + esc(f[k]) + '">' + (err[k] ? '<em class="acterr">' + esc(err[k]) + '</em>' : '') + '</label>';
  return '<div class="card actform" id="actForm"><div class="row spread"><b>' + (editing ? 'Edit activity' : 'Log an activity') + '</b><span class="sub">from your Apple Watch</span></div>'
    + '<div class="acttypes" id="actTypes">' + ACTIVITY_TYPES.map(t => '<button type="button" class="acttype ' + (f.type === t ? 'on' : '') + '" data-act="act-type" data-v="' + esc(t) + '" aria-pressed="' + (f.type === t) + '"><span>' + ACTIVITY_ICONS[t] + '</span>' + esc(t) + '</button>').join('') + '</div>'
    + (err.type ? '<em class="acterr">' + esc(err.type) + '</em>' : '')
    + (f.type === 'Other' ? '<label class="actf"><span>Activity name</span><input class="inp actinp acttext" id="act-name" data-actf="name" type="text" maxlength="60" placeholder="e.g. Snowshoeing" value="' + esc(f.name) + '">' + (err.name ? '<em class="acterr">' + esc(err.name) + '</em>' : '') + '</label>' : '')
    + '<label class="actf"><span>Date</span><input class="inp actinp acttext" id="act-day" data-actf="day" type="date" value="' + esc(f.day) + '">' + (err.day ? '<em class="acterr">' + esc(err.day) + '</em>' : '') + '</label>'
    + '<div class="actf" id="actTime" role="group" aria-labelledby="actTimeLabel"><span id="actTimeLabel">Time</span><div class="actgrid">'
    + '<label class="actf"><span>Hours</span><input class="inp actinp" id="act-hours" data-actf="hours" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="0" value="' + esc(f.hours) + '"></label>'
    + '<label class="actf"><span>Minutes</span><input class="inp actinp" id="act-minutes" data-actf="minutes" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="0" value="' + esc(f.minutes) + '"></label>'
    + '</div>' + (err.durationMin ? '<em class="acterr">' + esc(err.durationMin) + '</em>' : '') + '</div>'
    + '<div class="actgrid">' + num('calories', 'Active calories', 'numeric', 'kcal', 'optional') + num('avgHr', 'Avg heart rate', 'numeric', 'bpm', 'optional') + '</div>'
    + '<div class="actf"><span>Effort <i>1–10, optional</i></span><div class="effort" id="actEffort">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => '<button type="button" class="' + (String(f.effort) === String(n) ? 'on' : '') + '" data-act="act-effort" data-v="' + n + '" aria-label="Effort ' + n + '">' + n + '</button>').join('') + '</div></div>'
    + '<label class="actf"><span>Notes <i>optional</i></span><textarea class="noteinput" id="act-notes" data-actf="notes" rows="2" maxlength="1000" placeholder="How did it go?">' + esc(f.notes) + '</textarea></label>'
    + '<button class="btn-primary start actsave" id="actSave" data-act="act-save">' + (editing ? 'Save changes' : 'Save activity') + '</button>'
    + (editing ? '<button class="opt" data-act="act-cancel">Cancel edit</button>' : '') + '</div>';
}
function actItemHtml(a, withActions = true) {
  return '<div class="actitem" data-id="' + esc(a.id) + '"><div class="actic">' + actIcon(a) + '</div><div class="actbody"><div class="row spread"><b>' + esc(a.name) + '</b><span class="sub">' + esc(actDateLabel(a)) + '</span></div>'
    + '<div class="sub">' + esc(actStats(a)) + '</div>' + (a.notes ? '<div class="actnote">' + esc(a.notes) + '</div>' : '')
    + (withActions ? '<div class="row actbtns"><button data-act="act-edit" data-id="' + esc(a.id) + '">Edit</button><button data-act="act-share" data-id="' + esc(a.id) + '" class="sharebtn">⬆ Share</button><button class="btn-danger" data-act="act-del" data-id="' + esc(a.id) + '">Delete</button></div>' : '') + '</div></div>';
}
function viewActivities() {
  const list = sortActivitiesNewest(acts());
  return '<h1>Activities</h1><div class="sub">Dirt biking, skiing, walks, swimming and anything active outside the gym. Saved here and synced for Arnold.</div>'
    + actFormHtml()
    + '<h2>Logged activities' + (list.length ? ' <span class="sub">(' + list.length + ')</span>' : '') + '</h2>'
    + '<div class="card" id="actList">' + (list.length ? list.map(a => actItemHtml(a)).join('') : '<div class="empty">No activities yet. Log one above.</div>') + '</div>';
}
let actFormResetting = false;
function saveActivity() {
  const f = actForm();
  // Save exactly what is visible in the current form.
  for (const el of document.querySelectorAll('#actForm [data-actf]')) f[el.dataset.actf] = el.value;
  const r = validateActivityForm(f, { id: ui.actEditId || undefined, now: now() });
  if (!r.ok) { ui.actErrors = r.errors; render(); toast(Object.values(r.errors)[0]); return; }
  const list = acts();
  if (ui.actEditId) { const i = list.findIndex(a => a.id === ui.actEditId); if (i >= 0) list[i] = r.activity; else list.push(r.activity); }
  else list.push(r.activity);
  const editing = !!ui.actEditId;
  // iOS fires change/blur on the old field while the re-render removes it; ignore those so they can't refill the cleared form
  actFormResetting = true;
  ui.actForm = blankActForm(); ui.actEditId = null; ui.actErrors = null;
  persist(); render(false);
  setTimeout(() => { actFormResetting = false; }, 0); window.scrollTo(0, 0);
  toast(editing ? 'Activity updated' : 'Activity saved');
}
async function shareActivity(id) {
  const a = acts().find(x => x.id === id); if (!a) return;
  const text = buildActivityShareText(a);
  window.__lastShare = text;
  if (navigator.share) {
    try { await navigator.share({ title: 'FitMax activity', text }); return 'shared'; }
    catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
  }
  let ok = false;
  try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); ok = true; } } catch (e) { }
  toast(ok ? 'Copied' : 'Could not copy');
  return ok ? 'copied' : 'failed';
}

// ------------------------------------------------------------------ render
function revealNext() {
  if (ui.tab !== 'workout') return;
  const n = document.querySelector('.set.next');
  if (!n) return;
  const bar = $('#timerbar');
  const barH = (bar && !bar.classList.contains('hidden')) ? 150 : 80;
  const head = document.querySelector('.whead');
  const top = head ? head.getBoundingClientRect().bottom + 8 : 80;
  const r = n.getBoundingClientRect();
  if (r.top < top || r.bottom > window.innerHeight - barH) n.scrollIntoView({ block: 'center', behavior: 'instant' });
}
/** Remember which note field has focus (and the caret) so a re-render mid-typing doesn't interrupt it. */
function captureNoteFocus() {
  const a = document.activeElement;
  if (!a || a.tagName !== 'TEXTAREA' || !(a.dataset.note || a.id === 'wnotes' || a.id === 'snotes')) return null;
  return { sel: a.dataset.note ? `textarea[data-note="${a.dataset.note}"]` : '#' + a.id, start: a.selectionStart, end: a.selectionEnd };
}
function restoreNoteFocus(f) {
  if (!f) return;
  const el = document.querySelector(f.sel); if (!el) return;
  el.focus({ preventScroll: true });
  try { el.setSelectionRange(f.start, f.end); } catch (e) { }
}
let restoringActivityFocus = false;
function render(keepScroll = true) {
  const y = window.scrollY;
  const noteFocus = captureNoteFocus();
  const active = document.activeElement;
  let activityFocus = null;
  if (ui.tab === 'activities' && active && active.id && active.dataset && active.dataset.actf) {
    activityFocus = { id: active.id, form: ui.actForm, start: null, end: null, direction: null };
    try { activityFocus.start = active.selectionStart; activityFocus.end = active.selectionEnd; activityFocus.direction = active.selectionDirection; } catch (e) { }
  }
  const views = { home: viewHome, workout: viewWorkout, summary: viewSummary, history: viewHistory, activities: viewActivities, settings: viewSettings };
  if (ui.tab === 'workout' && !S.active) ui.tab = 'home';
  $('#app').innerHTML = (views[ui.tab] || viewHome)();
  $('#tabs').innerHTML = ui.tab === 'summary' ? '' : tabsHtml();
  $('#tabs').classList.toggle('hidden', ui.tab === 'summary');
  if (keepScroll) window.scrollTo(0, y);
  restoreNoteFocus(noteFocus);
  if (activityFocus && ui.tab === 'activities' && ui.actForm === activityFocus.form) {
    const el = document.getElementById(activityFocus.id);
    if (el) {
      restoringActivityFocus = true;
      try {
        el.focus({ preventScroll: true });
        if (activityFocus.start != null) el.setSelectionRange(activityFocus.start, activityFocus.end, activityFocus.direction || 'none');
      } catch (e) { } finally { restoringActivityFocus = false; }
    }
  }
  tick();
  if (ui.tab === 'workout') requestAnimationFrame(revealNext);
}

// ------------------------------------------------------------------ timers
function timerBar() {
  const t = S.active && S.active.timer, el = $('#timerbar');
  if (!t || ui.tab !== 'workout') { el.classList.add('hidden'); return; }
  const left = Math.max(0, Math.ceil((t.endAt - Date.now()) / 1000));
  el.classList.remove('hidden'); el.classList.toggle('run', t.kind === 'set');
  const key = t.kind + t.endAt + (t.e ?? '') + (t.s ?? '');
  const html = `<div class="in"><div class="t" id="tbTime">${fmtDur(left)}</div><div class="l"><b>${t.kind === 'rest' ? 'Rest' : esc(t.label)}</b>${esc(t.kind === 'rest' ? t.label : 'Hold steady…')}</div>` +
    (t.kind === 'rest' ? `<button data-act="rest-" aria-label="minus 15">−15</button><button data-act="rest+" aria-label="plus 15">+15</button><button data-act="rest-skip">Skip</button>` : `<button data-act="set-done">Done</button><button data-act="set-cancel">✕</button>`) + `</div>`;
  if (el.dataset.k !== key) { el.innerHTML = html; el.dataset.k = key; }
  else { const tt = $('#tbTime'); if (tt) tt.textContent = fmtDur(left); }
}
function tick() {
  const A = S.active;
  const c = $('#clock'); if (c && A) c.textContent = fmtDur((Date.now() - A.startedAt) / 1000);
  const cm = document.querySelector('.clockmini'); if (cm && A) cm.textContent = fmtDur((Date.now() - A.startedAt) / 1000);
  if (A && A.timer && Date.now() >= A.timer.endAt) {
    const t = A.timer; A.timer = null;
    if (t.kind === 'set') { beep(2); completeSet(t.e, t.s, t.total, true); return; }
    beep(1); persist();
  }
  timerBar();
}
setInterval(tick, 250);

/** Rest logic. Supersets: no rest between A1 and A2, rest (block rest) after each full round. */
function startRest(e, s) {
  const A = S.active; const ex = A.exercises[e];
  if (A.exercises.every(x => x.sets.every(y => y.done))) { A.timer = null; return; }
  const info = exInfo(ex.exId, ex.name);
  const scale = S.settings.restScale || 1;
  const mk = (secs, label) => { A.timer = { kind: 'rest', endAt: Date.now() + secs * 1000, total: secs, label }; };
  if (ex.block && ex.superset) {
    const mem = A.exercises.map((x, i) => i).filter(i => A.exercises[i].block === ex.block);
    const pos = mem.indexOf(e);
    const nxt = mem.slice(pos + 1).find(i => A.exercises[i].sets[s] && !A.exercises[i].sets[s].done);
    if (nxt !== undefined) { A.timer = null; return; }          // go straight to the partner exercise
    const left = mem.some(i => A.exercises[i].sets.some(y => !y.done));
    if (left) {
      let r = 0, first = null;
      for (; r < 12 && first === null; r++) first = mem.find(i => A.exercises[i].sets[r] && !A.exercises[i].sets[r].done) ?? null;
      mk(Math.round((ex.blockRest ?? 75) * scale), `Round ${r}: ${A.exercises[first].label} ${A.exercises[first].name}`);
    } else {
      const nx = A.exercises.find(x => x.sets.some(y => !y.done));
      mk(40, `Next: ${nx ? (nx.label ? nx.label + ' ' : '') + nx.name : 'finish'}`);
    }
    return;
  }
  if (info.kind === 'walk' || info.kind === 'cardio') {
    const nextEx = A.exercises.slice(e + 1).find(x => x.sets.some(y => !y.done));
    if (nextEx && ex.phase !== 'cooldown') mk(40, `Next: ${nextEx.label ? nextEx.label + ' ' : ''}${nextEx.name}`);
    else A.timer = null;
    return;
  }
  const last = s >= ex.sets.length - 1;
  const secs = last ? 40 : Math.round((ex.blockRest ?? ex.rest ?? info.rest) * scale);
  const nextEx = last ? A.exercises.slice(e + 1).find(x => x.sets.some(y => !y.done)) : null;
  mk(secs, last ? `Next: ${nextEx ? (nextEx.label ? nextEx.label + ' ' : '') + nextEx.name : 'finish'}` : `${ex.name} · ${info.kind === 'sled' ? 'push' : 'set'} ${s + 2} next`);
}
function completeSet(e, s, duration) {
  const A = S.active; const st = A.exercises[e].sets[s];
  if (duration) st.duration = Math.round(duration);
  st.done = true; startRest(e, s); persist(); render();
}

// ------------------------------------------------------------------ actions
function startWorkout() {
  unlockAudio(); keepAwake(true);
  const plan = ensurePlan();
  S.active = {
    id: 'w-' + Date.now(), date: now().toISOString(), startedAt: Date.now(), source: 'app', mode: plan.mode || 'auto', day: plan.day, title: plan.title,
    program: isProgram(plan) ? { day: plan.day } : undefined, emphasis: plan.emphasis, choices: plan.choices, exercises: structuredClone(plan.exercises), timer: null,
  };
  persist(); ui.tab = 'workout'; render(false); window.scrollTo(0, 0);
}

function endWorkout(force) {
  const A = S.active; if (!A) return;
  const total = A.exercises.reduce((a, e) => a + e.sets.length, 0), done = A.exercises.reduce((a, e) => a + e.sets.filter(s => s.done).length, 0);
  if (!force && done < total) {
    sheet(`<h3>End workout?</h3><div class="sub">${total - done} set${total - done === 1 ? '' : 's'} not checked off. Unchecked sets won't be logged.</div>
      <button class="opt btn-primary" data-act="end-confirm">End & see summary</button><button class="opt" data-act="close">Keep going</button>`);
    return;
  }
  closeSheet();
  const durationSec = Math.max(1, Math.round((Date.now() - A.startedAt) / 1000));
  const exercises = A.exercises.map(e => ({ exId: e.exId, name: e.name, label: e.label, block: e.block, phase: e.phase, zone: e.zone, zoneName: e.zoneName, sets: e.sets.filter(s => s.done).map(s => ({ ...s })) })).filter(e => e.sets.length);
  const w = { id: A.id, date: A.date, endedAt: new Date().toISOString(), source: 'app', emphasis: A.emphasis, program: A.program, durationSec, exercises };
  if (cleanNote(A.notes)) w.notes = cleanNote(A.notes);
  if (!w.program) delete w.program;
  w.calories = workoutCalories(w, S.settings);
  if (!exercises.length) { S.active = null; S.plan = null; persist(); keepAwake(false); ui.tab = 'home'; toast('Workout discarded — nothing was checked off.'); render(false); return; }
  S.workouts.push(w); S.summaryId = w.id; S.active = null; S.plan = null; S.programSel = null; persist(); keepAwake(false);
  ui.tab = 'summary'; render(false); window.scrollTo(0, 0);
}

function swapOptions(e) {
  const A = cur();
  const alts = isProgram(A) || A.mode === 'program' ? programAlternatives(A, e) : [];
  const generic = swapCandidates(A, e, { workouts: S.workouts, settings: S.settings, now: now() });
  const c = [...new Set([...alts, ...generic])].slice(0, 8);
  const preview = id => {
    if (alts.includes(id)) { try { return rx(swapInProgram(A, e, id, { workouts: S.workouts, settings: S.settings, now: now() })); } catch (err) { } }
    return rx(buildExercise(id, buildIndex(S.workouts), S.settings, now()));
  };
  sheet(`<h3>Swap ${esc(A.exercises[e].name)}</h3><div class="sub">${alts.length ? 'Program options first. ' : ''}Weights come from your history.</div>` +
    c.map(id => `<button class="opt" data-act="swap-do" data-e="${e}" data-id="${id}"><span><b>${esc(BY_ID[id].name)}</b>${alts.includes(id) ? ' <span class="badge b-reps">program</span>' : ''}<br><span class="sub">${esc(equipLabel(id))}</span></span><span class="sub">${esc(preview(id))}</span></button>`).join('') +
    `<div class="row" style="margin-top:8px"><button class="btn-ghost" data-act="swap-remove" data-e="${e}">Remove</button><button class="btn-ghost" data-act="swap-never" data-e="${e}">Never suggest</button><button class="btn-ghost" data-act="close">Cancel</button></div>`);
}

async function loadSeed(manual) {
  try {
    const r = await fetch('seed/fitbod-export.csv'); if (!r.ok) throw new Error(r.status);
    const text = await r.text(); if (!/^\uFEFF?date/i.test(text.trim())) throw new Error('not csv');
    const n = importCsv(text, 'bundled Fitbod history');
    S.seeded = true; persist(); return n;
  } catch (err) { S.seedAvailable = false; if (manual) toast('No bundled history here — use Import Fitbod CSV.'); return -1; }
}
let lastImport = null; // shown in Settings -> Data so the result stays visible after the toast fades
function importCsv(text, label) {
  const r = parseFitbodCSV(text, { bodyWeightLb: S.settings.bodyWeightLb });
  if (!r.workouts.length) { lastImport = { ok: false, msg: r.warnings[0] || 'No workouts found in that file.' }; toast(lastImport.msg); render(); return 0; }
  const added = store.mergeWorkouts(S, r.workouts);
  S.seeded = true; S.plan = null; persist();
  const unk = Object.keys(r.unknown).length;
  const already = r.workouts.length - added;
  const msg = (added ? `Imported ${added} workout${added === 1 ? '' : 's'} (${r.stats.sets} sets) from ${label}` : `No new workouts: all ${r.workouts.length} in that file are already in FitMax`)
    + (added && already > 0 ? ` · ${already} already there` : '') + (unk ? ` · ${unk} unrecognized exercise${unk === 1 ? '' : 's'} kept` : '');
  lastImport = { ok: true, msg: msg + ` · ${S.workouts.length} workouts stored` };
  toast(msg);
  render(); return added;
}
/** Decode CSV/JSON text: UTF-8, or UTF-16 when the file starts with a UTF-16 byte-order mark (some exports / apps). */
function decodeText(buf) {
  const b = new Uint8Array(buf);
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
  return new TextDecoder('utf-8').decode(b);
}
async function readFile(file) {
  if (file.arrayBuffer) { try { return decodeText(await file.arrayBuffer()); } catch (e) { /* fall back to FileReader */ } }
  return new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(f.result); f.onerror = () => rej(f.error || new Error('read failed')); f.readAsText(file); });
}
let pickerOpen = false, pendingRender = false;
function openPicker(sel) {
  const f = $(sel); if (!f) return;
  pickerOpen = true;
  const done = () => { window.removeEventListener('focus', onFocus); setTimeout(() => { if (pickerOpen && !(f.files && f.files.length)) endPicker(); }, 800); };
  const onFocus = () => done();
  window.addEventListener('focus', onFocus);
  f.click();
}
function endPicker() { pickerOpen = false; if (pendingRender) { pendingRender = false; if (ui.tab !== 'workout') render(); } }

async function exportBackup() {
  const text = store.exportBackup(S); const name = `fitmax-backup-${localDayKey(now())}.json`;
  S.lastBackup = now().toISOString(); persist();
  try {
    const file = new File([text], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'FitMax backup' }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  toast('Backup saved'); render();
}

/** Share a workout summary: iOS share sheet when available, otherwise copy to the clipboard. */
async function shareWorkout(id) {
  const w = S.workouts.find(x => x.id === id); if (!w) return;
  const text = buildShareText(w, { workouts: S.workouts, weightLog: S.weightLog, settings: S.settings });
  window.__lastShare = text;
  if (navigator.share) {
    try { await navigator.share({ title: 'FitMax workout', text }); return 'shared'; }
    catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
  }
  let ok = false;
  try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); ok = true; } } catch (e) { }
  if (!ok) {
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
    try { ok = document.execCommand('copy'); } catch (e) { } ta.remove();
  }
  toast(ok ? 'Copied' : 'Could not copy — long-press to select instead');
  return ok ? 'copied' : 'failed';
}

const ACTIONS = {
  tab: el => { ui.tab = el.dataset.v; render(false); window.scrollTo(0, 0); },
  'act-type': el => { const f = actForm(); f.type = el.dataset.v; if ($('#toast').textContent === 'Pick an activity.') $('#toast').classList.add('hidden'); if (ui.actErrors) delete ui.actErrors.type; render(); if (f.type === 'Other') { const n = $('#act-name'); if (n) n.focus({ preventScroll: true }); } },
  'act-effort': el => { const f = actForm(); f.effort = String(f.effort) === el.dataset.v ? '' : el.dataset.v; render(); },
  'act-save': () => saveActivity(),
  'act-cancel': () => { ui.actForm = blankActForm(); ui.actEditId = null; ui.actErrors = null; render(); },
  'act-edit': el => { const a = acts().find(x => x.id === el.dataset.id); if (!a) return; ui.actForm = formFromActivity(a); ui.actEditId = a.id; ui.actErrors = null; ui.tab = 'activities'; render(false); window.scrollTo(0, 0); },
  'act-share': el => shareActivity(el.dataset.id),
  'act-del': el => sheet('<h3>Delete this activity?</h3><div class="sub">It will be removed from Activities and from the cloud copy Arnold sees.</div><button class="opt btn-danger" data-act="act-del-do" data-id="' + esc(el.dataset.id) + '">Delete</button><button class="opt" data-act="close">Cancel</button>'),
  'act-del-do': el => { const gone = acts().find(a => a.id === el.dataset.id); if (gone && cloud) cloud.markDeleted('w', gone); S.activities = acts().filter(a => a.id !== el.dataset.id); if (ui.actEditId === el.dataset.id) { ui.actEditId = null; ui.actForm = blankActForm(); } persist(); closeSheet(); render(); toast('Activity deleted'); },
  start: () => { ui.noteOpen.clear(); startWorkout(); },
  note: el => {
    const e = +el.dataset.e, i = +el.dataset.s, k = noteKey(e, i);
    const st = S.active && S.active.exercises[e] && S.active.exercises[e].sets[i]; if (!st) return;
    if (ui.noteOpen.has(k) && !cleanNote(st.note)) ui.noteOpen.delete(k); else ui.noteOpen.add(k);
    render();
    const ta = document.querySelector(`textarea[data-note="${k}"]`);
    if (ta && ui.noteOpen.has(k)) { ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); ta.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  },
  shuffle: () => { S.planSeed++; S.plan = null; persist(); render(); },
  day: el => { const d = el.dataset.v; S.programSel = d === nextProgramDay(S.workouts) ? null : d; S.plan = null; persist(); render(); },
  choose: el => { S.programPrefs = { ...(S.programPrefs || {}), [el.dataset.key]: el.dataset.id }; S.plan = null; persist(); render(); },
  mode: el => { S.settings.planMode = el.dataset.v; S.plan = null; persist(); render(); },
  theme: el => { S.settings.theme = applyTheme(el.dataset.v); persist(); render(); },
  end: () => endWorkout(false),
  'end-confirm': () => endWorkout(true),
  close: () => closeSheet(),
  share: el => shareWorkout(el.dataset.id),
  logweight: () => { const i = $('#wlInput'); const v = parseFloat(i && i.value); if (isNaN(v)) { toast('Type your weight first.'); return; } logWeight(v); },
  'done-summary': () => { ui.tab = 'home'; render(false); window.scrollTo(0, 0); },
  seed: async () => { const n = await loadSeed(true); if (n === 0) toast('Bundled history already imported.'); render(); },
  'pick-csv': () => openPicker('#fileCsv'),
  'pick-json': () => openPicker('#fileJson'),
  export: () => exportBackup(),
  toggle: el => {
    const A = S.active; const e = +el.dataset.e, s = +el.dataset.s; const st = A.exercises[e].sets[s];
    if (st.done) { st.done = false; persist(); render(); return; }
    unlockAudio();
    if (A.timer && A.timer.kind === 'set' && A.timer.e === e && A.timer.s === s) A.timer = null;
    completeSet(e, s);
  },
  cycle: el => {
    const st = S.active.exercises[+el.dataset.e].sets[+el.dataset.s];
    const i = SLED_SETTINGS.indexOf(st.setting || 'Medium'); const nx = SLED_SETTINGS[(i + 1) % 3];
    S.active.exercises[+el.dataset.e].sets.forEach(x => { if (!x.done) x.setting = nx; });
    st.setting = nx; persist(); render();
  },
  play: el => {
    unlockAudio();
    const A = S.active; const e = +el.dataset.e, s = +el.dataset.s; const ex = A.exercises[e], st = ex.sets[s];
    const dur = st.duration || 30;
    A.timer = { kind: 'set', endAt: Date.now() + dur * 1000, total: dur, e, s, label: `${ex.name} · set ${s + 1}` };
    persist(); render();
  },
  'set-done': () => { const t = S.active.timer; if (!t) return; const el = Math.max(1, Math.round(t.total - (t.endAt - Date.now()) / 1000)); S.active.timer = null; completeSet(t.e, t.s, el); },
  'set-cancel': () => { S.active.timer = null; persist(); render(); },
  'rest+': () => { const t = S.active.timer; if (t) { t.endAt += 15000; persist(); tick(); } },
  'rest-': () => { const t = S.active.timer; if (t) { t.endAt -= 15000; persist(); tick(); } },
  'rest-skip': () => { S.active.timer = null; persist(); render(); },
  addset: el => { const ex = S.active.exercises[+el.dataset.e]; const c = structuredClone(ex.sets[ex.sets.length - 1]); c.done = false; delete c.note; ex.sets.push(c); persist(); render(); },
  rmset: el => { const ex = S.active.exercises[+el.dataset.e]; if (ex.sets.length > 1) ex.sets.pop(); persist(); render(); },
  addround: el => { for (const ex of S.active.exercises) if (ex.block === el.dataset.block) { const c = structuredClone(ex.sets[ex.sets.length - 1]); c.done = false; delete c.note; ex.sets.push(c); } persist(); render(); },
  rmround: el => { for (const ex of S.active.exercises) if (ex.block === el.dataset.block && ex.sets.length > 1) ex.sets.pop(); persist(); render(); },
  swap: el => swapOptions(+el.dataset.e),
  'swap-do': el => {
    const A = cur(); const e = +el.dataset.e; const id = el.dataset.id;
    if (A.mode === 'program' || isProgram(A)) A.exercises[e] = swapInProgram(A, e, id, { workouts: S.workouts, settings: S.settings, now: now() });
    else A.exercises[e] = buildExercise(id, buildIndex(S.workouts), S.settings, now());
    persist(); closeSheet(); render();
  },
  'swap-remove': el => { const A = cur(); A.exercises.splice(+el.dataset.e, 1); persist(); closeSheet(); render(); },
  'swap-never': el => { const A = cur(); const id = A.exercises[+el.dataset.e].exId; S.settings.excluded = [...new Set([...(S.settings.excluded || []), id])]; A.exercises.splice(+el.dataset.e, 1); persist(); closeSheet(); if (!S.active) S.plan = null; render(); toast('Hidden from auto workouts (see Settings).'); },
  unhide: () => { S.settings.excluded = []; S.plan = null; persist(); render(); },
  sw: el => { const k = el.dataset.k; S.settings[k] = !S.settings[k]; S.plan = null; persist(); render(); },
  delw: el => {
    sheet(`<h3>Delete this workout?</h3><div class="sub">It will be removed from history and progression.</div><button class="opt btn-danger" data-act="delw-do" data-id="${esc(el.dataset.id)}">Delete</button><button class="opt" data-act="close">Cancel</button>`);
  },
  'delw-do': el => { const gone = S.workouts.find(w => w.id === el.dataset.id); if (gone && cloud) cloud.markDeleted('w', gone); S.workouts = S.workouts.filter(w => w.id !== el.dataset.id); S.plan = null; persist(); closeSheet(); render(); },
  'cloud-sync': async () => { if (!cloud) return; const r = await cloud.syncNow(); if (r) toast(r.pushed || r.pulled ? `Synced · ${r.pushed} up, ${r.pulled} down` : 'Up to date'); },
  'cloud-signout': () => sheet(`<h3>Sign out of cloud sync?</h3><div class="sub">Your workouts stay on this phone and in the cloud. Changes made while signed out upload the next time you sign in.</div><button class="opt btn-primary" data-act="cloud-signout-do">Sign out</button><button class="opt" data-act="close">Cancel</button>`),
  'cloud-signout-do': async () => { closeSheet(); if (cloud) await cloud.signOut(); toast('Signed out of cloud sync'); },
  reset: () => sheet(`<h3>Erase everything?</h3><div class="sub">Deletes all workouts and settings on this device. Export a backup first if unsure.${cloud && cloud.signedIn ? ' Your cloud copy is kept, and this signs FitMax out of cloud sync.' : ''}</div><button class="opt btn-danger" data-act="reset-do">Erase all data</button><button class="opt" data-act="close">Cancel</button>`),
  'reset-do': async () => { if (cloud) await cloud.forget(); S = store.emptyState(); S.seeded = true; persist(); closeSheet(); ui.tab = 'home'; render(false); toast('All data erased.'); },
};

document.addEventListener('click', ev => {
  const el = ev.target.closest('[data-act]'); if (!el || el.tagName === 'SELECT') return;
  const f = ACTIONS[el.dataset.act]; if (f) { ev.preventDefault(); f(el); }
});
document.addEventListener('change', async ev => {
  const t = ev.target;
  if (t.id === 'histSel') { ui.histEx = t.value; render(); return; }
  if (t.dataset && t.dataset.actf && t.isConnected && !actFormResetting) { actForm()[t.dataset.actf] = t.value; return; }
  if (t.id === 'fileCsv' && t.files[0]) {
    const file = t.files[0]; pickerOpen = false; pendingRender = false;
    try { importCsv(await readFile(file), 'Fitbod CSV'); }
    catch (e) { lastImport = { ok: false, msg: `Could not read ${file.name || 'that file'}. If it is stored in iCloud, open it in Files first so it downloads, then try again.` }; toast(lastImport.msg); render(); }
    t.value = ''; return;
  }
  if (t.id === 'fileJson' && t.files[0]) {
    pickerOpen = false; pendingRender = false;
    let text;
    try { text = await readFile(t.files[0]); } catch (e) { toast('Could not read that backup file. Try again.'); t.value = ''; return; }
    const b = store.parseBackup(text);
    if (!b.ok) { toast(b.error); return; }
    S.settings = { ...DEFAULT_SETTINGS, ...b.settings }; S.workouts = []; store.mergeWorkouts(S, b.workouts); S.weightLog = b.weightLog; S.programPrefs = b.programPrefs || {}; if (b.activities) S.activities = b.activities; adoptActivities(); S.plan = null; S.seeded = true; persist();
    toast(`Restored ${b.workouts.length} workouts`); render(); t.value = ''; return;
  }
  if (t.dataset.set) {
    const k = t.dataset.set; let v = parseFloat(t.value);
    if (isNaN(v)) { render(); return; }
    if (k === 'targetMinutes') v = Math.min(45, Math.max(30, Math.round(v)));
    if (k === 'bodyWeightLb') { logWeight(v); return; }
    S.settings[k] = v; S.plan = null; persist(); render(); return;
  }
  if (t.dataset.f && S.active) {
    const st = S.active.exercises[+t.dataset.e].sets[+t.dataset.s]; const f = t.dataset.f;
    if (f === 'duration') { st.duration = parseDur(t.value); t.value = fmtDur(st.duration); }
    else { const v = parseFloat(t.value); st[f] = isNaN(v) ? 0 : (['reps', 'distance', 'lengths'].includes(f) ? Math.round(v) : v); t.value = fmtNum(st[f]); }
    persist(); // no re-render here: keeps the tap on the check button from being swallowed
  }
});
document.addEventListener('submit', async ev => {
  if (ev.target.id !== 'cloudForm') return;
  ev.preventDefault();
  const email = $('#cloudEmail').value, pw = $('#cloudPw').value;
  if (!email || !pw || !cloud) return;
  try {
    const r = await cloud.signIn(email, pw);
    toast(r ? `Cloud sync on · ${S.workouts.length} workouts synced` : 'Signed in · will sync when you have signal');
  } catch (e) { /* message shown in the card */ }
  if (ui.tab === 'settings') render();
});
document.addEventListener('input', ev => {
  const t = ev.target;
  if (t.dataset && t.dataset.actf && t.isConnected && !actFormResetting) { actForm()[t.dataset.actf] = t.value; if (ui.actErrors) delete ui.actErrors[(t.dataset.actf === 'hours' || t.dataset.actf === 'minutes') ? 'durationMin' : t.dataset.actf]; return; }
  if (t.tagName !== 'TEXTAREA') return;
  if (t.dataset.note && S.active) {
    const st = S.active.exercises[+t.dataset.e] && S.active.exercises[+t.dataset.e].sets[+t.dataset.s]; if (!st) return;
    setNote(st, t.value); persist();
    const btn = t.closest('.card') && [...t.closest('.card').querySelectorAll(`.notebtn[data-e="${t.dataset.e}"][data-s="${t.dataset.s}"]`)][0];
    if (btn) btn.classList.toggle('has', !!st.note);
    return;
  }
  if (t.id === 'wnotes' && S.active) { const n = cleanNote(t.value); if (n) S.active.notes = t.value; else delete S.active.notes; persist(); return; }
  if (t.id === 'snotes') {
    const w = S.workouts.find(x => x.id === t.dataset.wid); if (!w) return;
    const n = cleanNote(t.value); if (n) w.notes = t.value; else delete w.notes; persist(); return;
  }
});
// leaving a note field trims it; an emptied set note closes back to the compact row
document.addEventListener('focusout', ev => {
  const t = ev.target;
  if (!t || t.tagName !== 'TEXTAREA') return;
  if (t.dataset.note && S.active) {
    const st = S.active.exercises[+t.dataset.e] && S.active.exercises[+t.dataset.e].sets[+t.dataset.s]; if (!st) return;
    setNote(st, t.value); persist();
    if (!st.note) { ui.noteOpen.delete(t.dataset.note); if (ui.tab === 'workout') render(); }
    else if (t.value !== st.note) t.value = st.note;
    return;
  }
  if (t.id === 'wnotes' && S.active) { const n = cleanNote(t.value); if (n) S.active.notes = n; else delete S.active.notes; persist(); t.value = n; return; }
  if (t.id === 'snotes') {
    const w = S.workouts.find(x => x.id === t.dataset.wid); if (!w) return;
    const n = cleanNote(t.value); if (n) w.notes = n; else delete w.notes; persist(); t.value = n; return;
  }
});
// select the whole value when a field is focused so a tap + type overwrites it (handy mid-workout)
document.addEventListener('focusin', ev => {
  const t = ev.target;
  if (!t.classList || !t.classList.contains('inp') || t.tagName !== 'INPUT' || t.closest('#cloudForm')) return;
  if (t.dataset && t.dataset.actf) {
    if (restoringActivityFocus) return;
    // A delayed select must not select digits typed since focusing: the next key would replace them.
    const original = t.value;
    let changed = false;
    const mark = () => { changed = true; };
    t.addEventListener('beforeinput', mark);
    t.addEventListener('input', mark);
    setTimeout(() => {
      t.removeEventListener('beforeinput', mark);
      t.removeEventListener('input', mark);
      if (changed || !t.isConnected || document.activeElement !== t || t.value !== original) return;
      try { t.select(); } catch (e) { }
    }, 0);
    return;
  }
  setTimeout(() => { try { t.select(); } catch (e) { } }, 0);
});
$('#sheet').addEventListener('click', ev => { if (ev.target.id === 'sheet') closeSheet(); });

const THEMES = [
  { id: 'classic', name: 'Current', sw: ['#4f7cff', '#6a93ff', '#2fd27a'] },
  { id: 'neon-night', name: 'Neon Night', sw: ['#ffcf01', '#ff7a1a', '#ff2e88'] },
  { id: 'sunset-glass', name: 'Sunset Glass', sw: ['#ffcf01', '#ff7a1a', '#ff2e88'] },
  { id: 'bold-blocks', name: 'Bold Blocks', sw: ['#ffcf01', '#ff7a1a', '#ff2e88'] },
];
function themeFromUrl() {
  const q = new URLSearchParams(location.search).get('theme');
  return THEMES.some(t => t.id === q) ? q : null;
}
function applyTheme(id) {
  const t = THEMES.some(x => x.id === id) ? id : 'neon-night';
  if (t === 'classic') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'classic' ? '#0b0f1a' : '#000000');
  return t;
}
function currentTheme() {
  return themeFromUrl() || (THEMES.some(t => t.id === S.settings.theme) ? S.settings.theme : 'neon-night');
}

// ------------------------------------------------------------------ boot
async function boot() {
  applyTheme(currentTheme());
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => { });
  adoptActivities();
  if (S.active) keepAwake(true);
  if (S.active && ui.tab === 'home') ui.tab = 'workout';
  render(false);
  if (!S.seeded && S.workouts.length === 0 && !ui.seedTried) { ui.seedTried = true; const n = await loadSeed(false); render(); }
  startCloud();
}

// ------------------------------------------------------------------ cloud sync
function startCloud() {
  try {
    cloud = createCloud({ getState: () => S, apply: applyRemote, onStatus: updateCloudCard, now });
  } catch (e) { cloud = null; return; }
  cloud.start().catch(() => { });
  window.addEventListener('online', () => cloud.syncNow());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !cloud.signedIn) return;
    const s = cloud.status(); const age = s.lastSyncAt ? Date.now() - new Date(s.lastSyncAt).getTime() : Infinity;
    if (s.pending || age > 60000) cloud.syncNow();
  });
}
/** Cloud changes merged in by the sync engine (another device, or a fresh install pulling history). */
function applyRemote(patch) {
  if (patch.workouts) S.workouts = patch.workouts;
  if (patch.weightLog) S.weightLog = patch.weightLog;
  if (patch.activities) S.activities = patch.activities;
  if (patch.settings) { S.settings = { ...DEFAULT_SETTINGS, ...patch.settings }; applyTheme(currentTheme()); }
  if (patch.programPrefs) S.programPrefs = patch.programPrefs;
  if (!S.active) S.plan = null;
  if (S.workouts.length) S.seeded = true;
  adoptActivities();
  store.save(S);                                             // not persist(): this came from the cloud, nothing to re-upload
  if (pickerOpen) { pendingRender = true; return; }          // re-rendering now could interrupt an open file picker
  if (ui.tab !== 'workout' && !document.querySelector('#app input:focus, #app select:focus, #app textarea:focus')) render();
}
function fmtWhen(isoStr) {
  if (!isoStr) return 'never';
  const d = new Date(isoStr), t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return localDayKey(d) === localDayKey(new Date()) ? t : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', ' + t;
}
function cloudStatusText(s) {
  const q = s.pending ? `${s.pending} change${s.pending === 1 ? '' : 's'} waiting` : 'all changes saved';
  if (s.phase === 'signing-in') return 'Signing in…';
  if (s.phase === 'syncing') return 'Syncing…';
  if (s.phase === 'offline') return `Offline · ${q} · retries automatically`;
  if (s.phase === 'error') return `Sync problem: ${esc(s.error)} · ${q}`;
  return `Synced · ${q}`;
}
function cloudCardHtml() {
  const s = cloud ? cloud.status() : { configured: false };
  if (!s.configured) return '';
  if (!s.user) {
    return `<div class="card" id="cloudCard"><b>Cloud sync</b>
      <div class="sub">Optional. Backs up your workouts, body weight and settings to your account (same login as Snacktime) so Arnold can follow along. FitMax works fully offline either way.</div>
      <form id="cloudForm" class="cloudform" autocomplete="on">
        <input class="inp" type="email" id="cloudEmail" name="email" autocomplete="username" inputmode="email" autocapitalize="off" spellcheck="false" placeholder="Email" required>
        <input class="inp" type="password" id="cloudPw" name="password" autocomplete="current-password" placeholder="Password" required>
        <button type="submit" class="btn-primary" id="cloudSignIn" ${s.phase === 'signing-in' ? 'disabled' : ''}>${s.phase === 'signing-in' ? 'Signing in…' : 'Sign in'}</button>
      </form>
      ${s.error ? `<div class="sub cloud-err">${esc(s.error)}</div>` : ''}</div>`;
  }
  return `<div class="card" id="cloudCard"><div class="row spread"><b>Cloud sync</b><span class="badge b-reps">On</span></div>
    <div class="sub">Signed in as ${esc(s.user.email || 'your account')}</div>
    <div class="cloudstat cloud-${s.phase}" id="cloudStatus">${cloudStatusText(s)}</div>
    <div class="sub">Last synced: ${fmtWhen(s.lastSyncAt)}</div>
    <div class="row" style="flex-wrap:wrap;margin-top:10px"><button data-act="cloud-sync" id="cloudSyncBtn" ${s.phase === 'syncing' ? 'disabled' : ''}>Sync now</button><button class="btn-ghost" data-act="cloud-signout">Sign out</button></div></div>`;
}
function updateCloudCard() {
  if (ui.tab !== 'settings') return;
  const el = $('#cloudCard'); if (!el) return;
  if (el.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') {   // don't wipe what Jake is typing
    const b = $('#cloudSignIn'); const s = cloud.status();
    if (b) { b.disabled = s.phase === 'signing-in'; b.textContent = s.phase === 'signing-in' ? 'Signing in…' : 'Sign in'; }
    return;
  }
  const t = document.createElement('div'); t.innerHTML = cloudCardHtml();
  if (t.firstElementChild) el.replaceWith(t.firstElementChild);
}
window.__fitone = { get state() { return S; }, ui, render, ACTIONS, now, shareWorkout, logWeight, get wakeLock() { return wakeLock; }, keepAwake, get cloud() { return cloud; } };
boot();
