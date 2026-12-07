// "Program mode": Arnold's 3-day full-body rotation (A -> B -> C -> A ...) + optional Day 4 cardio.
// Weights in lb (dumbbells per hand). Program weights are used exactly as given until Jake has logged that
// exercise in this app; after that the program progression rule takes over (all sets hit target -> +5 lb).

import { buildIndex, topRulePrescription, maxRepsPrescription, programTimedPrescription, sledPrescription, cardioPrescription, estimateSeconds, nextPrescription, wrapWithWalks } from './engine.js';
import { BY_ID, zoneOf, zoneName } from './library.js';

export const DAYS = ['A', 'B', 'C'];
export const ROUND_REST = 75; // seconds; program says 60-90 s per round

// An item is one exercise; `options` lets Jake pick between alternatives for that slot (remembered in settings).
const dl = (ex, label) => ({ ex, label, sets: 3, reps: 5, weight: 135 });
export const PROGRAM = {
  name: 'Starter program (from Arnold)',
  days: {
    A: {
      title: 'Day A', focus: 'Deadlift · Press · Carry',
      // Floor path after the upstairs warm-up: Racks → Cables → Dumbbells, then back upstairs.
      blocks: [
        { id: 'A', zone: 'racks', rest: ROUND_REST, items: [
          { key: 'deadlift', options: [dl('trap_bar_deadlift', 'Trap bar'), dl('deadlift', 'Barbell')] },
          { ex: 'plank', sets: 3, duration: 45, step: 5, cap: 120 }] },
        { id: 'B', zone: 'cables', rest: 90, items: [
          { ex: 'cable_row', sets: 3, reps: 10, weight: 120 }] },
        { id: 'C', zone: 'dumbbells', rest: 90, items: [
          { ex: 'db_bench', sets: 3, reps: 8, weight: 45 }] },
        { id: 'D', zone: 'dumbbells', rest: 60, items: [
          { ex: 'farmer_carry', sets: 3, distance: 40, weight: 50 }] },
      ],
    },
    B: {
      title: 'Day B', focus: 'Squat · Pull · Hinge · Ski-prep finisher',
      // Cables → Dumbbells → Side room (goblet + finisher stay together so we visit the side room once), then upstairs.
      blocks: [
        { id: 'A', zone: 'cables', rest: 90, items: [
          { ex: 'lat_pulldown', sets: 3, reps: 10, weight: 120 }] },
        { id: 'B', zone: 'dumbbells', rest: 90, items: [
          { ex: 'db_shoulder_press', sets: 3, reps: 8, weight: 30 }] },
        { id: 'C', zone: 'dumbbells', rest: ROUND_REST, items: [
          { ex: 'db_rdl', sets: 3, reps: 10, weight: 50 },
          { ex: 'dip', sets: 3, reps: 12, max: true }] },
        { id: 'D', zone: 'side', rest: 75, items: [
          { ex: 'goblet_squat', sets: 3, reps: 10, weight: 50, cap: { weight: 60, repsMax: 15 } }] },
        { id: 'E', zone: 'side', rest: 45, items: [{ key: 'finisher', options: [
          { ex: 'walking_lunge', label: 'Walking lunges', sets: 2, reps: 20, weight: 0 },
          { ex: 'wall_sit', label: 'Wall sit', sets: 2, duration: 45, step: 5, cap: 60 }] }] },
      ],
    },
    C: {
      title: 'Day C', focus: 'Legs · Row · Bench · Sled',
      // Racks → Machines → Dumbbells, then upstairs for the sled (or incline-walk fallback) next to the cool-down.
      blocks: [
        { id: 'A', zone: 'racks', rest: 120, items: [
          { ex: 'bb_bench', sets: 3, reps: 8, weight: 105 }] },
        { id: 'B', zone: 'machines', rest: ROUND_REST, items: [
          { ex: 'leg_press', sets: 3, reps: 10, weight: 225 },
          { ex: 'seated_leg_curl', sets: 3, reps: 10, weight: 80 }] },
        { id: 'C', zone: 'dumbbells', rest: 75, items: [
          { ex: 'db_row', sets: 3, reps: 8, weight: 40 }] },
        { id: 'D', zone: 'upstairs', rest: 60, items: [{ key: 'finisher', options: [
          { ex: 'sled_push', label: 'Sled push', sets: 4, pushes: 4, setting: 'Medium' },
          { ex: 'walk_treadmill', label: 'Steep incline walk', fixed: { duration: 480, incline: 10, speed: 3.0 } }] }] },
      ],
    },
    D: {
      title: 'Day 4 · Cardio', focus: 'Optional · 30-40 min',
      blocks: [
        { id: 'A', rest: 0, items: [{ key: 'cardio', options: [
          { ex: 'walk_treadmill', label: 'Incline walk', duration: 1800, incline: 4, speed: 3.0, step: 120, max: 2400, cardio: true },
          { ex: 'cycling', label: 'Bike', duration: 1800, level: 8, step: 120, max: 2400, cardio: true }] }] },
      ],
    },
  },
};

/** Next day in the A -> B -> C rotation (Day 4 cardio never advances it). */
export function nextProgramDay(workouts) {
  const rot = workouts.filter(w => w.program && DAYS.includes(w.program.day)).sort((a, b) => new Date(a.date) - new Date(b.date));
  if (!rot.length) return 'A';
  return DAYS[(DAYS.indexOf(rot[rot.length - 1].program.day) + 1) % DAYS.length];
}

function lastWeightOf(idx, id) { const h = idx[id]; return h && h.length ? h[h.length - 1].weight : null; }

/** Build the prescription for one program item. idx = app-logged history, idxAll = everything incl. Fitbod, idxD = cardio-day history. */
export function prescribeItem(spec, ctx) {
  const info = BY_ID[spec.ex];
  const { idxApp, idxAll, idxD, now } = ctx;
  let p;
  if (spec.fixed) {                                 // fixed fallback, e.g. 8 min steep walk
    p = { note: 'start', sets: [{ duration: spec.fixed.duration, incline: spec.fixed.incline, speed: spec.fixed.speed, done: false, target: { duration: spec.fixed.duration, incline: spec.fixed.incline } }], last: null, lastWeight: 0 };
  } else if (spec.cardio) p = cardioPrescription(info, (idxD[spec.ex] || []), spec);
  else if (info.kind === 'timed') p = programTimedPrescription(info, idxApp[spec.ex] || [], spec);
  else if (info.kind === 'sled') p = sledPrescription(info, idxApp[spec.ex] || [], spec);
  else if (spec.max) p = maxRepsPrescription(info, idxAll[spec.ex] || [], spec);
  else p = topRulePrescription(info, idxApp[spec.ex] || [], spec, now);
  return {
    exId: spec.ex, name: info.name, kind: info.kind, rest: spec.rest ?? info.rest, note: p.note, last: p.last,
    lastWeight: p.lastWeight ?? lastWeightOf(idxApp, spec.ex), sets: p.sets, role: info.role, max: !!spec.max,
  };
}

export function buildCtx(workouts, now) {
  const app = workouts.filter(w => w.source === 'app');
  return { idxApp: buildIndex(app), idxAll: buildIndex(workouts), idxD: buildIndex(app.filter(w => w.program && w.program.day === 'D')), now };
}

/**
 * Build one program day. prefs = {'A.deadlift': 'deadlift', ...}.
 * Exercises carry block/label/blockRest so the UI can render supersets (A1/A2) and alternate them.
 */
export function buildProgramDay(day, { workouts, settings, now = new Date(), prefs = {} }) {
  const def = PROGRAM.days[day]; if (!def) throw new Error('unknown program day ' + day);
  const ctx = buildCtx(workouts, now);
  const exercises = [], choices = [];
  for (const block of def.blocks) {
    block.items.forEach((item, i) => {
      let spec = item, key = null;
      if (item.options) {
        key = `${day}.${item.key}`;
        spec = item.options.find(o => o.ex === prefs[key]) || item.options[0];
        choices.push({ key, selected: spec.ex, options: item.options.map(o => ({ id: o.ex, label: o.label })) });
      }
      const ex = prescribeItem(spec, ctx);
      ex.block = block.id; ex.blockRest = block.rest; ex.superset = block.items.length > 1;
      ex.label = block.items.length > 1 ? block.id + (i + 1) : block.id;
      ex.slotKey = key;
      const partner = block.items.map(it => it.ex || (it.options && it.options[0].ex)).find(id => id && zoneOf(id) !== 'any');
      const z = block.zone || (zoneOf(spec.ex) === 'any' && partner ? zoneOf(partner) : zoneOf(spec.ex));
      ex.zone = z; ex.zoneName = zoneName(z);
      exercises.push(ex);
    });
  }
  const withWalks = wrapWithWalks(exercises, settings);
  const plan = { mode: 'program', day, title: def.title, focus: def.focus, exercises: withWalks, choices, seed: 0 };
  plan.estSeconds = estimateSeconds(withWalks, settings);
  return plan;
}

/** Build the replacement exercise when swapping inside a program day. Options of the same slot keep their program spec. */
export function swapInProgram(plan, e, newId, { workouts, settings, now = new Date() }) {
  const old = plan.exercises[e];
  const ctx = buildCtx(workouts, now);
  const def = PROGRAM.days[plan.day];
  let spec = null;
  for (const b of def.blocks) for (const it of b.items) if (it.options && `${plan.day}.${it.key}` === old.slotKey) spec = it.options.find(o => o.ex === newId);
  let ex;
  if (spec) ex = prescribeItem(spec, ctx);
  else {
    // generic alternative: prescribe from history, keep the same number of sets/rounds, no start boost
    const idx = ctx.idxAll; const p = nextPrescription(newId, idx, { ...settings, startBoost: false }, now);
    const info = BY_ID[newId];
    ex = { exId: newId, name: info.name, kind: info.kind, rest: info.rest, note: p.note, last: p.last, lastWeight: p.lastWeight ?? lastWeightOf(idx, newId), sets: p.sets, role: info.role };
    while (ex.sets.length > old.sets.length && ex.sets.length > 1) ex.sets.pop();
    while (ex.sets.length < old.sets.length) { const c = structuredClone(ex.sets[ex.sets.length - 1]); c.done = false; ex.sets.push(c); }
  }
  const z = zoneOf(newId) === 'any' ? old.zone : zoneOf(newId);
  Object.assign(ex, { block: old.block, blockRest: old.blockRest, superset: old.superset, label: old.label, slotKey: old.slotKey, zone: z, zoneName: zoneName(z) });
  return ex;
}

/** Ids offered first when swapping a program exercise: the other options of its slot. */
export function programAlternatives(plan, e) {
  const old = plan.exercises[e];
  const c = (plan.choices || []).find(c => c.key === old.slotKey);
  return c ? c.options.map(o => o.id).filter(id => id !== old.exId) : [];
}
