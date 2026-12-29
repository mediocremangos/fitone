// Offline-first cloud sync for FitMax (pure logic; the Supabase adapter lives in remote.js).
//
// The phone stays the source of truth while offline: everything lives in localStorage 'fitone.v1' exactly as
// before. This module keeps its own small bookkeeping record under 'fitmax.sync.v1':
//   recs[key] = { fp, mod, dirty, base }  per synced record (key = 'w:<id>' | 'b:<id>' | 's:me')
//   tomb[key] = { mod, row }               local deletions waiting to reach the cloud
//   lastPull[table] = newest server synced_at seen
// A sync = scan (fingerprint local records; changed ones become dirty with mod = now) -> pull (merge cloud rows,
// newest updated_at wins) -> push (idempotent upserts by stable id; failures simply stay dirty = retry queue).
import { localDayKey } from './engine.js';
import { PROGRAM } from './program.js';
import { isActivity, isActivityRow, toActivityRow, fromActivityRow, normalizeActivity } from './activities.js';

export const META_KEY = 'fitmax.sync.v1';
export const TABLES = { w: 'fitmax_workouts', b: 'fitmax_bodyweight', s: 'fitmax_state' };
const EMPH = { push: 'Push focus', pull: 'Pull focus', legs: 'Leg focus' };
const BATCH = 200;

// ---------------------------------------------------------------- fingerprints
/** JSON with sorted keys and undefined dropped, so equal content always gives the same string. */
export function stableStringify(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
  if (Array.isArray(v)) return '[' + v.map(x => stableStringify(x === undefined ? null : x)).join(',') + ']';
  return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
}
/** Short content hash (FNV-1a 32-bit, two passes) of a record. */
export function fingerprint(v) {
  const s = stableStringify(v);
  let a = 0x811c9dc5, b = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995); }
  return (a >>> 0).toString(36) + '.' + (b >>> 0).toString(36) + '.' + s.length.toString(36);
}
const iso = t => (t == null ? null : new Date(t).toISOString());
const num = v => (v == null || v === '' ? null : Number(v));
const isNum = v => typeof v === 'number' && isFinite(v);

// ---------------------------------------------------------------- row mapping
const W_KNOWN = new Set(['id', 'date', 'endedAt', 'source', 'emphasis', 'durationSec', 'durationEstimated', 'calories', 'exercises', 'notes']);
function workingSets(e) { return (e.sets || []).filter(s => !s.warmup && s.done !== false); }
export function workoutTitle(w) {
  if (w.program && w.program.day) return (PROGRAM.days[w.program.day] || {}).title || 'Day ' + w.program.day;
  return w.source === 'fitbod' ? 'Fitbod workout' : (EMPH[w.emphasis] || 'Full body');
}
/** Local workout -> fitmax_workouts row (structured columns for SQL + the exact exercises array). */
export function toWorkoutRow(w, userId, updatedAt, deleted = false) {
  const exercises = Array.isArray(w.exercises) ? w.exercises : [];
  let sets = 0, reps = 0, vol = 0;
  for (const e of exercises) {
    if (e.phase) continue;                                   // warm-up / cool-down walks are not training volume
    for (const s of workingSets(e)) { sets++; reps += isNum(s.reps) ? s.reps : 0; vol += (isNum(s.reps) ? s.reps : 0) * (isNum(s.weight) ? s.weight : 0); }
  }
  const extra = {};
  for (const k of Object.keys(w)) if (!W_KNOWN.has(k) && w[k] !== undefined) extra[k] = w[k];
  const day = w.program && w.program.day ? String(w.program.day) : null;
  return {
    user_id: userId, id: String(w.id),
    started_at: iso(w.date), ended_at: iso(w.endedAt),
    source: w.source || 'app',
    mode: day ? 'program' : (w.source === 'app' || !w.source ? 'auto' : null),
    day_key: day, title: workoutTitle(w), emphasis: w.emphasis || null,
    duration_sec: isNum(w.durationSec) ? Math.round(w.durationSec) : null,
    duration_estimated: !!w.durationEstimated,
    total_sets: sets, total_reps: reps, total_volume_lb: Math.round(vol * 10) / 10,
    est_calories: isNum(w.calories) ? Math.round(w.calories) : null,
    exercise_count: exercises.filter(e => !e.phase).length,
    exercises, notes: w.notes || null, extra,
    deleted: !!deleted, updated_at: iso(updatedAt),
  };
}
/** fitmax_workouts row -> local workout object (inverse of toWorkoutRow). */
export function fromWorkoutRow(r) {
  const w = { id: r.id, date: iso(r.started_at) };
  if (r.ended_at) w.endedAt = iso(r.ended_at);
  w.source = r.source || 'app';
  if (r.emphasis) w.emphasis = r.emphasis;
  Object.assign(w, r.extra || {});
  if (r.duration_sec != null) w.durationSec = num(r.duration_sec);
  if (r.duration_estimated) w.durationEstimated = true;
  if (r.est_calories != null) w.calories = num(r.est_calories);
  w.exercises = Array.isArray(r.exercises) ? r.exercises : [];
  if (r.notes) w.notes = r.notes;
  return w;
}
export const weightId = e => 'bw-' + localDayKey(e.date);
export function toWeightRow(e, userId, updatedAt, deleted = false) {
  return { user_id: userId, id: weightId(e), logged_at: iso(e.date), weight_lb: Math.round(Number(e.lb) * 10) / 10, deleted: !!deleted, updated_at: iso(updatedAt) };
}
export function fromWeightRow(r) { return { date: iso(r.logged_at), lb: num(r.weight_lb) }; }
export function toStateRow(st, userId, updatedAt) {
  const s = st.settings || {};
  return {
    user_id: userId, settings: s, program_prefs: st.programPrefs || {},
    plan_mode: s.planMode || null, body_weight_lb: isNum(s.bodyWeightLb) ? s.bodyWeightLb : null,
    goal_low_lb: isNum(s.goalLowLb) ? s.goalLowLb : null, goal_high_lb: isNum(s.goalHighLb) ? s.goalHighLb : null,
    updated_at: iso(updatedAt),
  };
}
export function fromStateRow(r) { return { settings: r.settings || {}, programPrefs: r.program_prefs || {} }; }

/** The synced slice of FitMax state: {key: object} for every workout, bodyweight entry and the settings record. */
export function localRecords(S) {
  const out = new Map();
  for (const w of S.workouts || []) if (w && w.id) out.set('w:' + w.id, w);
  for (const a of S.activities || []) if (a && a.id) out.set('w:' + a.id, a);   // activities share fitmax_workouts
  for (const e of S.weightLog || []) if (e && e.date && isNum(Number(e.lb))) out.set('b:' + weightId(e), e);
  out.set('s:me', { settings: S.settings || {}, programPrefs: S.programPrefs || {} });
  return out;
}

// ---------------------------------------------------------------- engine
export function emptyMeta() { return { v: 1, userId: null, initial: true, recs: {}, tomb: {}, lastPull: {}, lastSyncAt: null, lastError: null }; }

export class SyncEngine {
  /**
   * remote:   { upsert(table, rows) -> [{id|user_id}], pullSince(table, since) -> rows, fetchByIds(table, ids) -> rows }
   * getState: () => FitMax state (S)
   * apply:    patch => void   patch = {workouts?, weightLog?, settings?, programPrefs?} (new values to assign + persist)
   * storage:  localStorage-like (meta only; never touches 'fitone.v1')
   */
  constructor({ remote, getState, apply, storage, now = () => new Date() }) {
    Object.assign(this, { remote, getState, apply, storage, now });
    this.meta = this.loadMeta();
    this.running = null; this.again = false;
  }
  loadMeta() {
    try { const m = JSON.parse(this.storage.getItem(META_KEY) || 'null'); if (m && m.v === 1) return { ...emptyMeta(), ...m }; } catch (e) { }
    return emptyMeta();
  }
  saveMeta() { try { this.storage.setItem(META_KEY, JSON.stringify(this.meta)); } catch (e) { } }
  /** Forget all bookkeeping (local data is untouched; next sign-in does a fresh merge). */
  reset() { this.meta = emptyMeta(); this.saveMeta(); }
  bindUser(userId) {
    if (this.meta.userId !== userId) { this.meta = { ...emptyMeta(), userId }; this.saveMeta(); }
  }
  pending() {
    return Object.values(this.meta.recs).filter(r => r.dirty).length + Object.keys(this.meta.tomb).length;
  }

  /** Fingerprint local records; anything new or changed becomes dirty (queued). Returns the dirty count. */
  scan() {
    const m = this.meta, nowIso = iso(this.now()), recs = localRecords(this.getState());
    let vanished = false;
    for (const [key, obj] of recs) {
      const fp = fingerprint(obj), r = m.recs[key];
      if (m.tomb[key]) delete m.tomb[key];                   // re-added locally (e.g. restored from a backup)
      if (!r) m.recs[key] = { fp, mod: nowIso, dirty: true, base: !!m.initial };
      else if (r.fp !== fp) m.recs[key] = { fp, mod: nowIso, dirty: true, base: false };
    }
    for (const key of Object.keys(m.recs)) {
      if (!recs.has(key)) { delete m.recs[key]; vanished = true; } // removed without an explicit delete (restore / erase): re-merge from cloud
    }
    if (vanished) m.lastPull = {};
    this.saveMeta();
    return this.pending();
  }

  /** Record an explicit delete so it reaches the cloud (and other devices) as deleted = true. */
  markDeleted(kind, obj) {
    const m = this.meta; if (!m.userId) return;              // never signed in: nothing in the cloud to delete
    const mod = this.now(), uid = m.userId;
    const row = kind === 'w' ? (isActivity(obj) ? toActivityRow(obj, uid, mod, true) : toWorkoutRow(obj, uid, mod, true)) : toWeightRow(obj, uid, mod, true);
    const key = kind + ':' + row.id;
    m.tomb[key] = { mod: iso(mod), row };
    delete m.recs[key];
    this.saveMeta();
  }

  /** Full sync: scan -> pull -> push. Safe to call repeatedly; concurrent calls coalesce. */
  sync(userId) {
    if (this.running) { this.again = true; return this.running; }
    this.running = (async () => {
      let result;
      try {
        do { this.again = false; result = await this._once(userId); } while (this.again);
        this.meta.lastSyncAt = iso(this.now()); this.meta.lastError = null; this.meta.initial = false;
        return result;
      } catch (e) {
        this.meta.lastError = String((e && e.message) || e); throw e;
      } finally { this.saveMeta(); this.running = null; }
    })();
    return this.running;
  }

  async _once(userId) {
    this.bindUser(userId);
    this.scan();
    const pulled = await this.pull();
    const pushed = await this.push();
    return { pulled, pushed, pending: this.pending() };
  }

  async pull() {
    const m = this.meta; let changed = 0;
    for (const k of ['s', 'w', 'b']) {
      const t = TABLES[k], since = m.lastPull[t] || null;
      const rows = await this.remote.pullSince(t, since);
      changed += this.merge(k, rows);
      for (const r of rows) if (r.synced_at && (!m.lastPull[t] || r.synced_at > m.lastPull[t])) m.lastPull[t] = r.synced_at;
      this.saveMeta();
    }
    return changed;
  }

  /** Merge cloud rows of one kind into local state (newest updated_at wins). Returns local changes made. */
  merge(k, rows) {
    if (!rows.length) return 0;
    const m = this.meta, S = this.getState();
    if (k === 's') {
      const r = rows[rows.length - 1], key = 's:me', rec = m.recs[key], rowMod = iso(r.updated_at);
      const obj = fromStateRow(r), fp = fingerprint(obj);
      if (rec && rec.fp === fp) { m.recs[key] = { fp, mod: rowMod, dirty: false, base: false }; return 0; }
      if (rec && rec.dirty && !rec.base && rec.mod > rowMod) return 0;
      this.apply({ settings: obj.settings, programPrefs: obj.programPrefs });
      const now = localRecords(this.getState()).get(key);    // app may merge defaults: fingerprint what it stored
      m.recs[key] = { fp: fingerprint(now), mod: rowMod, dirty: false, base: false };
      return 1;
    }
    if (k === 'w') {
      // Activity rows (source 'activity') go to state.activities; everything else stays a workout.
      const actIds = new Set((S.activities || []).map(a => String(a.id)));
      const isAct = r => isActivityRow(r) || (r.deleted && actIds.has(String(r.id)));
      const aRows = rows.filter(isAct), wRows = rows.filter(r => !isAct(r));
      let n = 0;
      if (wRows.length) n += this.mergeList('w', wRows, 'workouts');
      if (aRows.length) n += this.mergeList('w', aRows, 'activities');
      return n;
    }
    return this.mergeList(k, rows, 'weightLog');
  }

  mergeList(k, rows, field) {
    const m = this.meta, S = this.getState();
    const list = [...(S[field] || [])];
    const idOf = k === 'w' ? (x => String(x.id)) : weightId;
    const from = field === 'activities' ? fromActivityRow : k === 'w' ? fromWorkoutRow : fromWeightRow;
    const idx = new Map(list.map((x, i) => [idOf(x), i]));
    let changed = 0; const drop = new Set();
    for (const r of rows) {
      const key = k + ':' + r.id, rec = m.recs[key], tomb = m.tomb[key], rowMod = iso(r.updated_at);
      const localWins = rec && rec.dirty && !rec.base && rec.mod > rowMod;
      if (r.deleted) {
        if (tomb && tomb.mod <= rowMod) delete m.tomb[key];
        if (idx.has(r.id) && !drop.has(r.id) && !localWins) { drop.add(r.id); delete m.recs[key]; changed++; }
        continue;
      }
      if (tomb) { if (tomb.mod >= rowMod) continue; delete m.tomb[key]; }
      const obj = from(r), fp = fingerprint(obj);
      if (idx.has(r.id) && !drop.has(r.id)) {
        const cur = list[idx.get(r.id)];
        if (fingerprint(cur) === fp) { m.recs[key] = { fp, mod: rowMod, dirty: false, base: false }; continue; }
        if (localWins) continue;
        list[idx.get(r.id)] = obj;
      } else {
        drop.delete(r.id);
        idx.set(r.id, list.length); list.push(obj);
      }
      m.recs[key] = { fp, mod: rowMod, dirty: false, base: false };
      changed++;
    }
    if (!changed) return 0;
    let out = list.filter(x => !drop.has(idOf(x)));
    out.sort((a, b) => new Date(a.date) - new Date(b.date));
    if (field === 'activities') out = out.map(normalizeActivity);
    this.apply({ [field]: out });
    return changed;
  }

  async push() {
    const m = this.meta, uid = m.userId, S = this.getState(), recs = localRecords(S);
    let pushed = 0;
    for (const k of ['w', 'b', 's']) {
      const t = TABLES[k], rows = [], sent = [];
      for (const [key, rec] of Object.entries(m.recs)) {
        if (!rec.dirty || key[0] !== k) continue;
        const obj = recs.get(key); if (!obj) continue;
        rows.push(k === 'w' ? (isActivity(obj) ? toActivityRow(obj, uid, rec.mod) : toWorkoutRow(obj, uid, rec.mod)) : k === 'b' ? toWeightRow(obj, uid, rec.mod) : toStateRow(obj, uid, rec.mod));
        sent.push({ key, fp: rec.fp });
      }
      for (const [key, tb] of Object.entries(m.tomb)) if (key[0] === k) { rows.push({ ...tb.row, user_id: uid }); sent.push({ key, tomb: tb.mod }); }
      for (let i = 0; i < rows.length; i += BATCH) {
        const part = rows.slice(i, i + BATCH), meta = sent.slice(i, i + BATCH);
        const echoed = await this.remote.upsert(t, part);
        const ok = new Set((echoed || []).map(r => (k === 's' ? 's:me' : k + ':' + r.id)));
        const stale = [];
        for (const s of meta) {
          if (s.tomb) { if (m.tomb[s.key] && m.tomb[s.key].mod === s.tomb) delete m.tomb[s.key]; }
          else if (m.recs[s.key] && m.recs[s.key].fp === s.fp) m.recs[s.key].dirty = false;
          if (!ok.has(s.key)) stale.push(s.key);           // server kept a newer row: fetch it below
          pushed++;
        }
        this.saveMeta();
        if (stale.length) {
          const fresh = k === 's' ? await this.remote.pullSince(t, null) : await this.remote.fetchByIds(t, stale.map(x => x.slice(2)));
          for (const key of stale) if (m.recs[key]) m.recs[key].base = true;  // let the server copy win the merge
          this.merge(k, fresh); this.saveMeta();
        }
      }
    }
    return pushed;
  }
}
