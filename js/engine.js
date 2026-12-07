// FitMax engine: workout generation, progressive overload, time + calorie estimates.
// Pure functions (no DOM / storage) so they can be unit-tested in node.
import { EXERCISES, BY_ID, GROUP_MUSCLES, exInfo, ZONES, ZONE_WALK_ORDER, zoneOf, zoneName } from './library.js';

export const DEFAULT_SETTINGS = {
  bodyWeightLb: 208, goalLowLb: 198, goalHighLb: 200, age: 29, heightIn: 68,
  planMode: 'program',      // 'program' (A/B/C rotation) or 'auto' (generator)
  theme: 'neon-night',      // neon-night (default) | sunset-glass | bold-blocks | classic
  targetMinutes: 40,        // generator aims for targetMinutes ± 3 and always stays within 30-45
  assertive: true,          // slightly more aggressive progression
  restScale: 1,             // multiplies rest times
  walkEnabled: true, walkSpeed: 3.0, walkIncline: 3,
  startBoost: true,         // first prescription after an import starts ~5% above recent weights on main lifts
  excluded: [],
  sound: true, vibrate: true,
};

export const MIN_WORKOUT_MIN = 30, MAX_WORKOUT_MIN = 45;
export const STRENGTH_MET = 4.0; // blended resistance-training MET incl. rest periods (Compendium: 3.5 moderate .. 6.0 vigorous)

// ---------------------------------------------------------------- utils
export const DAY = 86400000;
export function roundTo(x, step) { return Math.round(x / step) * step; }
export function fmtNum(n) { return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10); }
export function localDayKey(d) {
  const x = new Date(d);
  return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
}
export function daysBetween(a, b) { return (new Date(b) - new Date(a)) / DAY; }
export function fmtDur(sec) {
  sec = Math.max(0, Math.round(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return m + ':' + String(s).padStart(2, '0');
}
export function parseDur(str) {
  str = String(str).trim();
  if (!str) return 0;
  if (str.includes(':')) { const [m, s] = str.split(':'); return (parseInt(m, 10) || 0) * 60 + (parseInt(s, 10) || 0); }
  return Math.round(parseFloat(str) || 0);
}
function hash01(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
function median(a) { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; }

// ---------------------------------------------------------------- time estimate
export const SEC_PER_REP = 3.5, SET_SETUP = 6, TRANSITION = 40, WALK_TRANSITION = 20;
// Program days run supersets with plates/DBs to change: slightly slower reps and longer setup.
// The old 10-min overhead is gone — every session now has a real 7:00 warm-up walk and 3:00 cool-down walk.
export const PROGRAM_TIMING = { secPerRep: 4, setup: 15, transition: 60, overhead: 0 };
export const WARMUP_SEC = 7 * 60, COOLDOWN_SEC = 3 * 60;
const STD_TIMING = { secPerRep: SEC_PER_REP, setup: SET_SETUP, transition: TRANSITION, overhead: 0 };
const YD_PER_SEC = 1.2, SEC_PER_PUSH = 25;

export function setSeconds(info, set, T = STD_TIMING) {
  if (info.kind === 'walk' || info.kind === 'timed' || info.kind === 'cardio') return (set.duration || 0) + T.setup;
  if (info.kind === 'carry') return (set.distance || 40) / YD_PER_SEC + T.setup;
  if (info.kind === 'sled') return (set.lengths || 1) * SEC_PER_PUSH + T.setup;
  const spr = info.id === 'walking_lunge' ? 2.2 : T.secPerRep;
  return (set.reps || 0) * spr + T.setup;
}
function restOf(ex, settings) { return (ex.rest ?? exInfo(ex.exId, ex.name).rest) * (settings.restScale || 1); }
export function exerciseSeconds(ex, settings, T = STD_TIMING) {
  const info = exInfo(ex.exId, ex.name);
  const n = ex.sets.length;
  if (!n) return 0;
  let t = 0;
  for (const s of ex.sets) t += setSeconds(info, s, T);
  if (info.kind === 'walk' || info.kind === 'cardio') return t + WALK_TRANSITION;
  t += (n - 1) * restOf(ex, settings);
  return t + T.transition;
}
export function estimateSeconds(exercises, settings) {
  const program = exercises.some(e => e.block);
  const T = program ? PROGRAM_TIMING : STD_TIMING;
  let total = 0; const seen = new Set();
  for (const ex of exercises) {
    if (!ex.block) { total += exerciseSeconds(ex, settings, T); continue; }
    if (seen.has(ex.block)) continue; seen.add(ex.block);
    const members = exercises.filter(x => x.block === ex.block);
    if (members.length === 1) { total += exerciseSeconds(ex, { ...settings }, T); continue; }
    // superset: members alternate; rest only after each full round
    const rounds = Math.max(...members.map(m => m.sets.length));
    let active = 0;
    for (const m of members) { const info = exInfo(m.exId, m.name); for (const st of m.sets) active += setSeconds(info, st, T); }
    total += active + (rounds - 1) * (ex.blockRest ?? 75) * (settings.restScale || 1) + T.transition;
  }
  const cardioOnly = exercises.every(e => ['walk', 'cardio'].includes(exInfo(e.exId, e.name).kind));
  return total + (program && !cardioOnly ? T.overhead : 0);
}

// ---------------------------------------------------------------- calories
/** ACSM walking equation -> METs. speed in mph, grade in percent. */
export function walkMET(speedMph, inclinePct) {
  const v = speedMph * 26.8224; // m/min
  const vo2 = 0.1 * v + 1.8 * v * (inclinePct / 100) + 3.5;
  return vo2 / 3.5;
}
function cardioMET(info, set) {
  if (info.kind === 'walk' || /walk/.test(info.id)) return walkMET(set.speed || 3.0, set.incline || 0);
  if (info.met) return info.met;
  if (/run/.test(info.id)) return 8.3;
  if (/cycl|bike/.test(info.id)) return 6.8;
  if (info.id === 'jumping_jack' || info.id === 'high_knee') return 8.0;
  return 6.0;
}
/**
 * MET-based calories: kcal = MET * kg * hours.
 *  - cardio segments (walk / bike / run) use their own MET (walking: ACSM equation incl. incline)
 *  - everything else is "strength time" (elapsed minus cardio) at a blended MET 4.0 that already includes rest
 *  - conditioning moves with a higher MET (sled 8.0, carry 5.5, trap-bar deadlift 6.0 ...) add (MET-4) for their active seconds
 */
export function workoutCalories(workout, settings) {
  const kg = (settings.bodyWeightLb || 208) * 0.45359237;
  let cardioSec = 0, kcal = 0;
  for (const e of workout.exercises) {
    const info = exInfo(e.exId, e.name);
    if (info.kind === 'walk' || info.kind === 'cardio') {
      for (const s of e.sets) {
        if (s.done === false) continue;
        const d = s.duration || 0;
        cardioSec += d;
        kcal += cardioMET(info, s) * kg * d / 3600;
      }
    } else if (info.met && info.met > STRENGTH_MET) {
      let active = 0;
      for (const s of e.sets) if (s.done !== false && !s.warmup) active += setSeconds(info, s, { ...STD_TIMING, setup: 0 });
      kcal += (info.met - STRENGTH_MET) * kg * active / 3600;
    }
  }
  const strengthSec = Math.max(0, (workout.durationSec || 0) - cardioSec);
  kcal += STRENGTH_MET * kg * strengthSec / 3600;
  return Math.round(kcal);
}

// ---------------------------------------------------------------- history index
/** Working (non-warmup, completed) sets for an exercise record. */
function workingSets(ex) { return ex.sets.filter(s => !s.warmup && s.done !== false); }

/** exId -> chronological list of sessions {date, workoutId, source, sets, weight, repsMin, repsAvg, durations, target} */
export function buildIndex(workouts) {
  const idx = {};
  const ws = [...workouts].sort((a, b) => new Date(a.date) - new Date(b.date));
  for (const w of ws) {
    for (const e of w.exercises) {
      if (e.phase === 'warmup' || e.phase === 'cooldown') continue;
      const sets = workingSets(e);
      if (!sets.length) continue;
      const weights = sets.map(s => s.weight || 0);
      const weight = median(weights);
      const atW = sets.filter(s => Math.abs((s.weight || 0) - weight) < 0.01);
      const reps = (atW.length ? atW : sets).map(s => s.reps || 0);
      const durs = sets.map(s => s.duration || 0);
      const tgt = sets.find(s => s.target);
      const rec = {
        date: w.date, workoutId: w.id, source: w.source || 'app', sets, weight,
        repsMin: Math.min(...reps), repsAvg: reps.reduce((a, b) => a + b, 0) / reps.length,
        durMin: Math.min(...durs), durMed: median(durs), incline: median(sets.map(s => s.incline || 0)), speed: median(sets.map(s => s.speed || 0)),
        target: tgt ? tgt.target : null, name: e.name,
        distMin: Math.min(...sets.map(s => s.distance ?? Infinity)), durTotal: sets.reduce((a, s) => a + (s.duration || 0), 0),
        level: median(sets.map(s => s.level || 0)), setting: sets[sets.length - 1].setting || null, program: w.program || null,
      };
      (idx[e.exId] ||= []).push(rec);
    }
  }
  return idx;
}

/** Days since each muscle was last trained (Infinity if never), weighting primary muscles. */
export function muscleRecovery(workouts, now) {
  const last = {};
  for (const w of workouts) {
    const t = new Date(w.date).getTime();
    for (const e of w.exercises) {
      if (!workingSets(e).length) continue;
      const info = exInfo(e.exId, e.name);
      for (const m of (info.muscles || [])) last[m] = Math.max(last[m] || 0, t);
      for (const m of (info.secondary || [])) last[m] = Math.max(last[m] || 0, t - 0.75 * DAY); // secondary counts as lighter work
    }
  }
  const out = {};
  for (const m of ['quads', 'hams', 'glutes', 'calves', 'chest', 'shoulders', 'triceps', 'back', 'biceps', 'core', 'forearms'])
    out[m] = last[m] ? (new Date(now).getTime() - last[m]) / DAY : Infinity;
  return out;
}

export function inferEmphasis(workout) {
  const c = { push: 0, pull: 0, legs: 0 };
  for (const e of workout.exercises) {
    const info = exInfo(e.exId, e.name);
    if (c[info.group] !== undefined) c[info.group] += workingSets(e).length;
  }
  return Object.entries(c).sort((a, b) => b[1] - a[1])[0][0];
}

/** Which full-body emphasis comes next: the group (push/pull/legs) trained least recently; ties rotate from last emphasis. */
export function pickEmphasis(workouts, now) {
  const rec = muscleRecovery(workouts, now);
  const avg = g => {
    const ms = GROUP_MUSCLES[g]; const v = ms.map(m => Math.min(rec[m], 30));
    return v.reduce((a, b) => a + b, 0) / v.length;
  };
  const order = ['push', 'pull', 'legs'];
  const lastW = [...workouts].sort((a, b) => new Date(b.date) - new Date(a.date))[0];
  const lastE = lastW ? (lastW.emphasis || inferEmphasis(lastW)) : 'legs';
  const nextInCycle = order[(order.indexOf(lastE) + 1) % 3];
  let best = nextInCycle, bestScore = avg(nextInCycle) + 0.5; // slight bias to the natural rotation
  for (const g of order) { if (g === lastE) continue; const s = avg(g); if (s > bestScore) { best = g; bestScore = s; } }
  return best;
}

// ---------------------------------------------------------------- progression
function inc(info, weight) {
  if (info.equip === 'dumbbell' && info.inc === 2.5) return weight >= 30 ? 5 : 2.5;
  return info.inc || 5;
}
function lastOf(idx, id) { const a = idx[id]; return a && a.length ? a[a.length - 1] : null; }

/**
 * Prescribe the next session for one exercise using double progression.
 * Returns {sets:[{reps|duration,weight,...}], note, last, weight, reps}
 *  - all sets at (top of range - 1 when assertive) -> add weight, reps reset to bottom of range
 *  - else hit target -> +1 rep (+2 if beat target by 2+ and assertive)
 *  - missed target -> repeat; missed twice in a row (or far below range) -> deload 10%
 *  - long layoff -> start back lighter
 *  - first prescription after a Fitbod import -> ~+5% on main lifts (see startBoost)
 */
export function nextPrescription(id, idx, settings, now) {
  const info = exInfo(id);
  const hist = idx[id] || [];
  const last = hist.length ? hist[hist.length - 1] : null;
  const [lo, hi] = info.range;
  const nSets = info.sets;
  const a = settings.assertive !== false;

  if (info.kind === 'walk') return walkPrescription(info, hist, settings);
  if (info.kind === 'timed') return timedPrescription(info, hist, settings, now);
  if (info.kind === 'carry') return topRulePrescription(info, hist, { sets: info.sets, distance: info.distance || 40, weight: roundTo(info.start * (settings.bodyWeightLb || 208) / 208, 5), inc: info.inc }, now);
  if (info.kind === 'sled') return sledPrescription(info, hist, {});
  if (info.kind === 'cardio') return cardioPrescription(info, hist, { duration: 1800, incline: 0, speed: 3, level: 8, step: 120, max: 2400 });

  const mk = (weight, reps, note, extra = {}) => ({
    note, weight, reps, last: last ? summarizeLast(info, last) : null,
    sets: Array.from({ length: nSets }, () => ({ reps, weight, done: false, target: { reps, weight } })), ...extra,
  });

  // ---- no history for this exercise
  if (!last) {
    let w = info.kind === 'bw' ? 0 : roundTo(info.start * (settings.bodyWeightLb || 210) / 210, inc(info, info.start));
    if (info.basedOn && info.kind !== 'bw') {
      const b = lastOf(idx, info.basedOn[0]);
      if (b) w = Math.max(inc(info, 10), roundTo(b.weight * info.basedOn[1], inc(info, b.weight)));
    }
    return mk(w, Math.min(hi, lo + 1), 'new');
  }

  let w = last.weight;
  const stp = inc(info, w);
  const gap = daysBetween(last.date, now);
  const tReps = last.target ? last.target.reps : null;
  const missed = tReps != null ? last.repsMin < tReps : last.repsMin < lo;

  // ---- long layoff: ease back in
  if (gap >= 35 && info.kind !== 'bw') {
    const f = gap >= 140 ? 0.85 : gap >= 70 ? 0.9 : 0.95;
    const nw = Math.max(0, roundTo(w * f, stp));
    return mk(nw, Math.min(hi, Math.max(lo, last.repsMin)), nw < w ? 'return' : 'repeat');
  }

  // ---- consecutive misses at this weight
  let misses = 0;
  for (let i = hist.length - 1; i >= 0; i--) {
    const h = hist[i];
    if (Math.abs(h.weight - w) > 0.01) break;
    const t = h.target ? h.target.reps : null;
    if ((t != null ? h.repsMin < t : h.repsMin < lo)) misses++; else break;
  }
  if (misses >= 2 || (missed && last.repsMin <= lo - 2)) {
    const nw = info.kind === 'bw' ? Math.max(0, w - stp) : Math.max(0, roundTo(w * 0.9, stp));
    return mk(nw, Math.min(hi, lo + 2), 'deload');
  }
  if (missed) return mk(w, Math.max(lo, tReps != null ? tReps : lo), 'repeat');

  const topThreshold = a ? hi - 1 : hi;
  const fromImport = last.source === 'fitbod' || last.source === 'import';
  if (last.repsMin >= topThreshold) {
    // add weight; reps reset toward bottom of range
    return mk(w + stp, Math.min(hi - 1, lo + (a ? 1 : 0)), 'up');
  }
  const boost = fromImport && settings.startBoost !== false;
  if (boost && info.main && info.kind !== 'bw') {
    // "he could push a bit more": ~+5% on main lifts, or one more notch of reps when a jump is too coarse
    const k = Math.round(0.05 * w / stp);
    if (k >= 1 || stp / w <= 0.07) return mk(w + Math.max(1, k) * stp, Math.max(lo, Math.min(hi, last.repsMin - 1)), 'up');
    return mk(w, Math.min(hi, last.repsMin + 2), 'reps');
  }
  const beat = tReps != null ? last.repsMin - tReps : 0;
  const bump = (a && beat >= 2) || boost ? 2 : 1;
  const base = tReps != null ? Math.max(tReps, last.repsMin) : last.repsMin;
  return mk(w, Math.min(hi, base + bump), 'reps');
}

function summarizeLast(info, h) {
  if (info.kind === 'carry') return `${h.sets.length}×${fmtNum(h.distMin)} yd` + (h.weight ? ` @ ${fmtNum(h.weight)}` : '');
  if (info.kind === 'sled') return `${h.sets.length} pushes @ ${h.setting || '?'}`;
  if (info.kind === 'cardio') return `${fmtDur(h.durTotal)}` + (h.level ? ` · level ${fmtNum(h.level)}` : '');
  if (info.kind === 'walk') return `${fmtDur(h.durMed)} @ ${fmtNum(h.incline || 0)}%`;
  if (info.kind === 'timed') return `${h.sets.length}×${fmtDur(h.durMed)}` + (h.weight ? ` @ ${fmtNum(h.weight)}` : '');
  const w = h.weight ? ` @ ${fmtNum(h.weight)}` : '';
  return `${h.sets.length}×${h.repsMin}${w}`;
}

/** Program "top rule": hit the target on every set -> add one increment (5 lb / hand); miss -> repeat; miss twice -> deload 10%. */
export function topRulePrescription(info, hist, spec, now) {
  const field = spec.distance != null ? 'distance' : 'reps';
  const base = spec[field];
  const stp = spec.inc || 5;
  const last = hist.length ? hist[hist.length - 1] : null;
  const mk = (weight, target, note) => ({
    note, weight, [field]: target, reps: field === 'reps' ? target : undefined, lastWeight: last ? last.weight : null, last: last ? summarizeLast(info, last) : null,
    sets: Array.from({ length: spec.sets }, () => ({ [field]: target, weight, done: false, target: { [field]: target, weight } })),
  });
  if (!last) return mk(spec.weight, base, 'start');
  let w = last.weight;
  const gap = daysBetween(last.date, now);
  if (gap >= 35 && w > 0) {
    const f = gap >= 140 ? 0.85 : gap >= 70 ? 0.9 : 0.95;
    return mk(Math.max(0, roundTo(w * f, stp)), base, 'return');
  }
  const got = field === 'distance' ? last.distMin : last.repsMin;
  const tgt = last.target && last.target[field] != null ? last.target[field] : base;
  const sameDone = last.sets.length >= spec.sets;
  if (got >= tgt && sameDone) {
    const cap = spec.cap;
    if (cap && field === 'reps' && w + stp > cap.weight) {
      if (tgt < cap.repsMax) return mk(w, tgt + 1, 'reps');
    }
    return mk(w + stp, base, 'up');
  }
  let misses = 0;
  for (let i = hist.length - 1; i >= 0; i--) {
    const h = hist[i]; if (Math.abs(h.weight - w) > 0.01) break;
    const t = h.target && h.target[field] != null ? h.target[field] : base;
    const g = field === 'distance' ? h.distMin : h.repsMin;
    if (g < t || h.sets.length < spec.sets) misses++; else break;
  }
  if (misses >= 2 && w > 0) return mk(Math.max(0, roundTo(w * 0.9, stp)), base, 'deload');
  return mk(w, tgt, 'repeat');
}

/** Dips etc: "max reps" - prefill with last session's reps so it is a beat-it target, track reps. */
export function maxRepsPrescription(info, hist, spec) {
  const last = hist.length ? hist[hist.length - 1] : null;
  const reps = last ? Math.max(1, Math.round(last.repsAvg)) : (spec.reps || 10);
  return {
    note: 'max', weight: 0, reps, lastWeight: 0, last: last ? summarizeLast(info, last) : null,
    sets: Array.from({ length: spec.sets }, () => ({ reps, weight: 0, done: false, target: { reps, weight: 0, max: true } })),
  };
}

/** Program timed holds: all sets completed -> +step seconds up to cap; miss -> repeat; two misses -> -10%. */
export function programTimedPrescription(info, hist, spec) {
  const last = hist.length ? hist[hist.length - 1] : null;
  const step = spec.step || 5, cap = spec.cap || info.range[1];
  const mk = (d, note) => ({ note, weight: 0, duration: d, lastWeight: 0, last: last ? summarizeLast(info, last) : null,
    sets: Array.from({ length: spec.sets }, () => ({ duration: d, weight: 0, done: false, target: { duration: d } })) });
  if (!last) return mk(spec.duration, 'start');
  const tgt = last.target && last.target.duration != null ? last.target.duration : spec.duration;
  const all = last.sets.length >= spec.sets && last.durMin >= tgt * 0.98;
  if (all) { const d = Math.min(cap, tgt + step); return mk(d, d > tgt ? 'reps' : 'repeat'); }
  let misses = 0;
  for (let i = hist.length - 1; i >= 0; i--) { const h = hist[i]; const t = h.target && h.target.duration != null ? h.target.duration : spec.duration; if (h.durMin < t * 0.9 || h.sets.length < spec.sets) misses++; else break; }
  if (misses >= 2) return mk(Math.max(15, Math.round(tgt * 0.9 / 5) * 5), 'deload');
  return mk(tgt, 'repeat');
}

export const SLED_SETTINGS = ['Low', 'Medium', 'High'];
/** Sled push: log setting + lengths per push. 4 pushes -> 6 pushes, then up one setting and back to 4. */
export function sledPrescription(info, hist, spec) {
  const last = hist.length ? hist[hist.length - 1] : null;
  const mk = (pushes, setting, note) => ({
    note, weight: 0, setting, pushes, lastWeight: 0, last: last ? summarizeLast(info, last) : null,
    sets: Array.from({ length: pushes }, () => ({ lengths: 1, setting, done: false, target: { lengths: 1, setting, pushes } })),
  });
  if (!last) return mk(spec.pushes || 4, spec.setting || 'Medium', 'start');
  const setting = last.setting || 'Medium', pushes = last.sets.length;
  const tgt = last.target && last.target.pushes != null ? last.target.pushes : pushes;
  if (pushes >= tgt) {
    if (pushes >= 6) { const i = SLED_SETTINGS.indexOf(setting); return i >= 0 && i < 2 ? mk(4, SLED_SETTINGS[i + 1], 'up') : mk(6, setting, 'repeat'); }
    return mk(Math.min(6, pushes + 1), setting, 'reps');
  }
  return mk(Math.max(4, tgt), setting, 'repeat');
}

/** Cardio day (walk or bike): +2 min a session up to 40, then +1% incline (walk) or +1 level (bike) and back to 30. */
export function cardioPrescription(info, hist, spec) {
  const walk = info.kind === 'walk';
  const last = hist.length ? hist[hist.length - 1] : null;
  const mk = (dur, incline, level, note) => ({
    note, weight: 0, duration: dur, incline, level, lastWeight: 0, last: last ? summarizeLast(info, last) : null,
    sets: [walk ? { duration: dur, incline, speed: spec.speed || 3, done: false, target: { duration: dur, incline } } : { duration: dur, level, done: false, target: { duration: dur, level } }],
  });
  if (!last) return mk(spec.duration, spec.incline ?? 0, spec.level, 'start');
  const tgt = last.target && last.target.duration != null ? last.target.duration : spec.duration;
  const incline = Math.max(last.incline || 0, spec.incline ?? 0) , level = last.level || spec.level;
  if (last.durTotal >= tgt * 0.95) {
    if (tgt >= spec.max) return walk ? mk(spec.duration, Math.min(12, incline + 1), level, 'up') : mk(spec.duration, incline, level + 1, 'up');
    return mk(Math.min(spec.max, tgt + spec.step), incline, level, 'reps');
  }
  return mk(tgt, incline, level, 'repeat');
}

function timedPrescription(info, hist, settings, now) {
  const [lo, hi] = info.range;
  const a = settings.assertive !== false;
  const step = (info.timedStep || 5) * (a ? 2 : 1);
  const last = hist.length ? hist[hist.length - 1] : null;
  const mk = (dur, weight, note) => ({
    note, weight, duration: dur, last: last ? summarizeLast(info, last) : null,
    sets: Array.from({ length: info.sets }, () => ({ duration: dur, weight: info.weighted ? weight : 0, done: false, target: { duration: dur, weight } })),
  });
  if (!last) {
    let w = info.weighted ? roundTo(info.start * (settings.bodyWeightLb || 210) / 210, 5) : 0;
    if (info.basedOn) { const b = null; }
    return mk(info.start, w, 'new');
  }
  const tgt = last.target ? last.target.duration : null;
  const base = tgt != null ? tgt : last.durMed;
  const hit = tgt != null ? last.durMin >= tgt * 0.98 : true;
  const w = last.weight || 0;
  let misses = 0;
  for (let i = hist.length - 1; i >= 0; i--) {
    const h = hist[i]; const t = h.target ? h.target.duration : null;
    if (t != null && h.durMin < t * 0.9) misses++; else break;
  }
  if (misses >= 2) return mk(Math.max(lo, Math.round(base * 0.9 / 5) * 5), w, 'deload');
  if (!hit) return mk(Math.max(lo, base), w, 'repeat');
  let d = Math.round((base + step) / 5) * 5;
  if (d > hi) {
    if (info.weighted) return mk(lo, w + inc(info, w), 'up');
    d = hi;
    return mk(d, w, d > base ? 'reps' : 'repeat');
  }
  return mk(d, w, 'reps');
}

function walkPrescription(info, hist, settings) {
  const last = hist.length ? hist[hist.length - 1] : null;
  const baseIncline = settings.walkIncline ?? 3;
  const speed = settings.walkSpeed || 3.0;
  let dur = 420, incline = baseIncline, note = 'new';
  if (last) {
    const lastDur = last.sets.reduce((a, s) => a + (s.duration || 0), 0) || 420;
    incline = Math.max(baseIncline, last.incline || 0);
    dur = lastDur + 30;
    note = 'reps';
    if (dur > 600) { incline = Math.min(10, incline + 1); dur = 480; note = 'up'; }
    else if (last.target && last.sets.some(s => (s.duration || 0) < last.target.duration * 0.9)) { dur = last.target.duration; note = 'repeat'; incline = last.target.incline ?? incline; }
  }
  dur = Math.max(300, Math.round(dur / 15) * 15);
  return {
    note, duration: dur, incline, speed, weight: 0, last: last ? summarizeLast(info, last) : null,
    sets: [{ duration: dur, incline, speed, done: false, target: { duration: dur, incline } }],
  };
}

// ---------------------------------------------------------------- generator
const GROUP_OF_ROLE = {};
const POOLS = {};
for (const e of EXERCISES) { if (e.gen) (POOLS[e.role] ||= []).push(e.id); }

function slotPlan(emphasis, rec) {
  const base = ['squat', 'hpush', 'hpull', 'hinge'];
  let extra;
  if (emphasis === 'push') extra = [['vpush'], ['triceps', 'shoulder']];
  else if (emphasis === 'pull') extra = [['vpull'], ['biceps', 'rear']];
  else {
    const pushRec = Math.min(rec.shoulders, rec.triceps), pullRec = rec.back;
    extra = [[pushRec >= pullRec ? 'vpush' : 'vpull'], ['squat2', 'hinge2', 'calves']];
  }
  return [['squat'], ['hpush'], ['hpull'], ['hinge'], ...extra, ['core']];
}

function scoreCandidate(id, ctx) {
  const info = BY_ID[id];
  const { rec, idx, now, seed, lastIds } = ctx;
  let s = 0;
  // recovery: prefer muscles that have rested >= ~2 days
  const days = info.muscles.map(m => Math.min(rec[m] ?? 30, 14));
  const r = days.length ? days.reduce((a, b) => a + b, 0) / days.length : 7;
  s += Math.min(r, 6) * 0.45 - (r < 1.5 ? 2 : 0);
  // novelty: penalise very recent repeats, mild bonus for time since last
  const h = idx[id];
  if (h && h.length) {
    const gapDays = daysBetween(h[h.length - 1].date, now);
    s += Math.min(gapDays, 14) * 0.06;                      // mild bonus for not having done it lately
    if (gapDays <= 45) s += 0.7; else if (gapDays > 180) s -= 2.2; else if (gapDays > 90) s -= 1.2;  // prefer lifts with fresh, trustworthy weights
    const pos = lastIds.indexOf(id);           // 0 = in last workout
    if (pos === 0) s -= 3; else if (pos === 1) s -= 1.5; else if (pos === 2) s -= 0.5;
    s += Math.min(Math.log(1 + h.length), 2.2) * 0.45; // familiarity: he mostly gets exercises he actually does
  } else s -= 0.3;
  if (info.equip === 'barbell') s -= 0.6;           // barbell lifts take longer to set up; less often
  s += hash01(seed + '|' + id) * 1.4;               // deterministic variety
  return s;
}

/**
 * Generate today's full-body workout. Every session covers legs (squat + hinge), push, pull, core and an
 * incline treadmill walk; the emphasis (push / pull / legs) adds extra volume and rotates with recovery.
 */
export function generateWorkout({ workouts, settings, now = new Date(), seed = 0, emphasis = null }) {
  const st = { ...DEFAULT_SETTINGS, ...settings };
  const idx = buildIndex(workouts);
  const rec = muscleRecovery(workouts, now);
  const emph = emphasis || pickEmphasis(workouts, now);
  const sorted = [...workouts].sort((a, b) => new Date(b.date) - new Date(a.date));
  const recent = sorted.slice(0, 3).map(w => w.exercises.filter(e => workingSets(e).length).map(e => e.exId));
  const ctx = { rec, idx, now, seed: String(seed) + localDayKey(now), lastIds: { indexOf: id => recent.findIndex(r => r.includes(id)) } };

  const chosen = [];
  const usedMuscles = {};
  const slots = slotPlan(emph, rec);
  for (const roles of slots) {
    let pool = [];
    for (const r of roles) pool = pool.concat(POOLS[r] || []);
    pool = pool.filter(id => !chosen.includes(id) && !(st.excluded || []).includes(id));
    if (!pool.length) continue;
    let best = null, bestS = -1e9;
    for (const id of pool) {
      let s = scoreCandidate(id, ctx);
      const prim = BY_ID[id].muscles[0];
      if (usedMuscles[prim]) s -= 1.2 * usedMuscles[prim];
      if (s > bestS) { bestS = s; best = id; }
    }
    chosen.push(best);
    const prim = BY_ID[best].muscles[0]; usedMuscles[prim] = (usedMuscles[prim] || 0) + 1;
  }

  const exercises = chosen.map(id => buildExercise(id, idx, st, now));
  const plan = { emphasis: emph, exercises, seed };
  if (st.walkEnabled) {
    const w = buildExercise('walk_treadmill', idx, st, now);
    w.zone = 'upstairs'; w.zoneName = 'Upstairs';
    exercises.push(w);
  }
  plan.exercises = arrangeByZone(wrapWithWalks(plan.exercises, st));
  fitToTime(plan, st, idx, now, ctx);
  plan.exercises = arrangeByZone(plan.exercises); // re-pair if fitToTime dropped a partner
  plan.estSeconds = estimateSeconds(plan.exercises, st);
  return plan;
}

export function buildExercise(id, idx, settings, now) {
  const info = BY_ID[id];
  const p = nextPrescription(id, idx, settings, now);
  const h = idx[id]; const lastWeight = h && h.length ? h[h.length - 1].weight : null;
  const zone = info.zone && info.zone !== 'any' ? info.zone : 'any';
  return { exId: id, name: info.name, kind: info.kind, rest: info.rest, note: p.note, last: p.last, lastWeight, sets: p.sets, role: info.role, zone, zoneName: zoneName(zone) };
}

function fitToTime(plan, st, idx, now, ctx) {
  const T = Math.min(MAX_WORKOUT_MIN - 2, Math.max(MIN_WORKOUT_MIN + 2, st.targetMinutes || 40));
  const hiSec = (T + 2) * 60, loSec = (T - 4) * 60;
  const est = () => estimateSeconds(plan.exercises, st);
  const ex = plan.exercises;
  const isAcc = e => !BY_ID[e.exId].main && BY_ID[e.exId].kind !== 'walk';
  let guard = 0;
  while (est() > hiSec && guard++ < 40) {
    // 1) accessories 3 -> 2 sets
    const a = [...ex].reverse().find(e => isAcc(e) && e.sets.length > 2 && BY_ID[e.exId].kind !== 'timed');
    if (a) { a.sets.pop(); continue; }
    // 2) drop the extra emphasis accessory (non-core, non-main, last such)
    const dropIdx = ex.map((e, i) => [e, i]).filter(([e]) => isAcc(e) && BY_ID[e.exId].group !== 'core').map(([, i]) => i).pop();
    if (dropIdx !== undefined) { ex.splice(dropIdx, 1); continue; }
    // 3) trim treadmill walk toward 5 min (last resort: the walk is meant to progress)
    const w = ex.find(e => e.kind === 'walk' && !e.phase);
    if (w && w.sets[0].duration > 330) { w.sets[0].duration -= 30; w.sets[0].target.duration = w.sets[0].duration; continue; }
    // 4) compounds 3 -> 2 sets from the end
    const c = [...ex].reverse().find(e => BY_ID[e.exId].main && e.sets.length > 2);
    if (c) { c.sets.pop(); continue; }
    // 5) core sets
    const k = [...ex].reverse().find(e => BY_ID[e.exId].group === 'core' && e.sets.length > 1);
    if (k) { k.sets.pop(); continue; }
    break;
  }
  guard = 0;
  while (est() < loSec && guard++ < 20) {
    const a = ex.find(e => isAcc(e) && BY_ID[e.exId].kind !== 'timed' && e.sets.length < 3);
    if (a) { a.sets.push(structuredClone(a.sets[a.sets.length - 1])); a.sets[a.sets.length - 1].done = false; continue; }
    const c = ex.find(e => BY_ID[e.exId].main && e.sets.length < 4 && e.sets.length >= 3 && est() < loSec - 240);
    if (c) { c.sets.push(structuredClone(c.sets[c.sets.length - 1])); continue; }
    const t = ex.find(e => BY_ID[e.exId].kind === 'timed' && e.sets.length < 3);
    if (t) { t.sets.push(structuredClone(t.sets[0])); continue; }
    const w = ex.find(e => e.kind === 'walk' && !e.phase);
    if (w && w.sets[0].duration < 720) { w.sets[0].duration += 60; w.sets[0].target.duration = w.sets[0].duration; continue; }
    break;
  }
}

/** Alternatives for swapping an exercise: same role (or sibling role) first, ranked by the generator's score. */
export function swapCandidates(plan, exIndex, { workouts, settings, now = new Date() }) {
  const cur = plan.exercises[exIndex];
  const info = BY_ID[cur.exId] || exInfo(cur.exId);
  const idx = buildIndex(workouts), rec = muscleRecovery(workouts, now);
  const ctx = { rec, idx, now, seed: 'swap' + localDayKey(now), lastIds: { indexOf: () => -1 } };
  const used = plan.exercises.map(e => e.exId);
  const sibling = { squat: ['squat', 'squat2'], hinge: ['hinge', 'hinge2'], hpush: ['hpush', 'chest2'], vpush: ['vpush'], hpull: ['hpull'], vpull: ['vpull'], core: ['core'], walk: [], biceps: ['biceps', 'rear'], triceps: ['triceps', 'shoulder'], shoulder: ['shoulder', 'triceps'] };
  const roles = sibling[info.role] || [info.role];
  let pool = [];
  for (const r of roles) pool = pool.concat(POOLS[r] || []);
  if (info.group !== 'cardio') for (const e of EXERCISES) if (e.gen && e.group === info.group && !pool.includes(e.id) && e.kind !== 'walk') pool.push(e.id);
  pool = pool.filter(id => !used.includes(id));
  const curZone = cur.zone || zoneOf(cur.exId);
  const inSuperset = !!cur.superset;
  const ranked = pool.map(id => {
    let s = scoreCandidate(id, ctx) + (BY_ID[id].role === info.role ? 2 : 0);
    const z = zoneOf(id);
    if (z === curZone) s += 3;
    else if (inSuperset && z !== 'any') s -= 8; // keep a superset in one zone
    return { id, s };
  }).sort((a, b) => b.s - a.s);
  const same = ranked.filter(x => zoneOf(x.id) === curZone || zoneOf(x.id) === 'any');
  return (inSuperset && same.length ? same : ranked).map(x => x.id);
}


/** Fixed 7:00 warm-up / 3:00 cool-down treadmill walks. They do not progress and are excluded from history. */
export function fixedWalk(phase, settings = {}) {
  const duration = phase === 'warmup' ? WARMUP_SEC : COOLDOWN_SEC;
  const speed = settings.walkSpeed || 3.0;
  const incline = 2; // easy, fixed — not the progressing training walk
  return {
    exId: 'walk_treadmill', name: phase === 'warmup' ? 'Warm-up Walk' : 'Cool-down Walk',
    kind: 'walk', phase, zone: 'upstairs', zoneName: 'Upstairs', rest: 0, note: phase, last: null, lastWeight: 0, role: 'walk',
    sets: [{ duration, incline, speed, done: false, target: { duration, incline } }],
  };
}
export function wrapWithWalks(exercises, settings = {}) {
  const already = exercises.some(e => e.phase === 'warmup') && exercises.some(e => e.phase === 'cooldown');
  if (already) return exercises;
  return [fixedWalk('warmup', settings), ...exercises, fixedWalk('cooldown', settings)];
}

/**
 * Order a plan so it walks zone-to-zone with no backtracking: warm-up (upstairs) → floor left-to-right
 * then the side room → any remaining upstairs work (sled, training walk) → cool-down.
 * Same-zone lifts are paired into supersets; a leftover exercise is straight sets.
 * Bodyweight core (`zone === 'any'`) attaches to a floor zone that needs a partner.
 */
export function arrangeByZone(exercises) {
  const warmup = [], cooldown = [], upstairs = [], floor = [], core = [];
  for (const e of exercises) {
    const z = e.zone || zoneOf(e.exId);
    e.zone = z; e.zoneName = zoneName(z === 'any' ? 'side' : z);
    if (e.phase === 'warmup') warmup.push(e);
    else if (e.phase === 'cooldown') cooldown.push(e);
    else if (z === 'upstairs') upstairs.push(e);
    else if (z === 'any') core.push(e);
    else floor.push(e);
  }
  const count = {};
  for (const e of floor) count[e.zone] = (count[e.zone] || 0) + 1;
  for (const c of core) {
    let host = ZONE_WALK_ORDER.find(z => count[z] && count[z] % 2 === 1);
    if (!host) host = [...ZONE_WALK_ORDER].reverse().find(z => count[z]) || 'side';
    c.zone = host; c.zoneName = zoneName(host);
    floor.push(c); count[host] = (count[host] || 0) + 1;
  }
  const letters = 'ABCDEFGHJKLM';
  const ordered = [];
  let n = 0;
  for (const z of ZONE_WALK_ORDER) {
    const items = floor.filter(e => e.zone === z);
    // pair in listed order (already the generator's slot order within the zone)
    for (let i = 0; i < items.length; ) {
      const id = letters[n++] || String(n);
      if (i + 1 < items.length) {
        for (const [j, ex] of [items[i], items[i + 1]].entries()) {
          ex.block = id; ex.superset = true; ex.blockRest = 75; ex.label = id + (j + 1);
          ordered.push(ex);
        }
        i += 2;
      } else {
        const ex = items[i];
        ex.block = id; ex.superset = false; ex.blockRest = ex.rest; ex.label = id;
        ordered.push(ex);
        i += 1;
      }
    }
  }
  for (const ex of upstairs) { ex.zone = 'upstairs'; ex.zoneName = 'Upstairs'; }
  return [...warmup, ...ordered, ...upstairs, ...cooldown];
}

export { ZONES, ZONE_WALK_ORDER, zoneOf, zoneName };

export function summarizeWorkoutStats(workouts) {
  const out = { count: workouts.length, sets: 0, volume: 0 };
  for (const w of workouts) for (const e of w.exercises) for (const s of workingSets(e)) { out.sets++; out.volume += (s.reps || 0) * (s.weight || 0); }
  return out;
}

/** Weekly (Mon-start) counts for the last n weeks, newest last. */
export function weeklyCounts(workouts, now = new Date(), n = 8) {
  const d = new Date(now); d.setHours(0, 0, 0, 0);
  const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dow);
  const start = d.getTime();
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const a = start - i * 7 * DAY, b = a + 7 * DAY;
    out.push({ start: a, count: workouts.filter(w => { const t = new Date(w.date).getTime(); return t >= a && t < b; }).length });
  }
  return out;
}

/** New personal bests in `workout` compared with everything logged before it. Returns readable strings. */
export function findPRs(workout, prevWorkouts) {
  const idx = buildIndex(prevWorkouts.filter(w => w.id !== workout.id));
  const out = [];
  for (const e of workout.exercises) {
    const info = exInfo(e.exId, e.name); const hist = idx[e.exId];
    const sets = e.sets.filter(s => !s.warmup && s.done !== false);
    if (!hist || !sets.length || info.kind === 'walk' || info.kind === 'cardio' || info.kind === 'sled') continue;
    const mx = (arr, f) => Math.max(0, ...arr.map(f));
    if (info.kind === 'timed') {
      const best = mx(sets, s => s.duration || 0), prev = Math.max(...hist.map(h => mx(h.sets, s => s.duration || 0)));
      if (best > prev) out.push(`${e.name}: ${best}s hold`);
      continue;
    }
    const top = mx(sets, s => s.weight || 0), prevTop = Math.max(...hist.map(h => mx(h.sets, s => s.weight || 0)));
    const unit = info.kind === 'carry' || (info.equip === 'dumbbell' && !info.single) ? 'lb/hand' : 'lb';
    if (top > 0 && top > prevTop) { out.push(`${e.name}: ${fmtNum(top)} ${unit}`); continue; }
    if (top === 0 && info.kind !== 'carry') {
      const best = mx(sets, s => s.reps || 0), prev = Math.max(...hist.map(h => mx(h.sets, s => s.reps || 0)));
      if (best > prev) out.push(`${e.name}: ${best} reps`);
    }
  }
  return out;
}
