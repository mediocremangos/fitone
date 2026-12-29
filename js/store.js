// Local persistence (localStorage) + JSON backup/restore. Works in node tests via an injectable storage.
import { DEFAULT_SETTINGS } from './engine.js';

const KEY = 'fitone.v1'; // keep this key so existing installs keep their data after the FitMax rename

export const BACKUP_FORMAT = 'fitone-backup'; // keep the format id so older backups still restore


let storage = (typeof localStorage !== 'undefined') ? localStorage : null;
export function useStorage(s) { storage = s; }

export function emptyState() {
  return {
    version: 1, settings: { ...DEFAULT_SETTINGS }, workouts: [], plan: null, active: null, summaryId: null,
    seeded: false, weightLog: [], activities: [], lastBackup: null, planSeed: 0, programPrefs: {}, programSel: null, created: new Date().toISOString(),
  };
}

export function load() {
  try {
    const raw = storage && storage.getItem(KEY);
    if (!raw) return emptyState();
    const s = JSON.parse(raw);
    return { ...emptyState(), ...s, settings: { ...DEFAULT_SETTINGS, ...(s.settings || {}) } };
  } catch (e) { console.warn('load failed', e); return emptyState(); }
}

export function save(state) {
  try { storage && storage.setItem(KEY, JSON.stringify(state)); return true; }
  catch (e) { console.warn('save failed', e); return false; }
}

export function exportBackup(state) {
  return JSON.stringify({
    format: BACKUP_FORMAT, version: 1, exportedAt: new Date().toISOString(),
    settings: state.settings, workouts: state.workouts, weightLog: state.weightLog, programPrefs: state.programPrefs,
    activities: state.activities || [],
  }, null, 1);
}

/** Parse a backup; returns {ok, workouts, settings, weightLog, error}. */
export function parseBackup(text) {
  try {
    const b = JSON.parse(text);
    if (b.format !== BACKUP_FORMAT || !Array.isArray(b.workouts)) return { ok: false, error: 'Not a FitMax backup file.' };
    return { ok: true, workouts: b.workouts, settings: b.settings || {}, weightLog: b.weightLog || [], programPrefs: b.programPrefs || {}, activities: Array.isArray(b.activities) ? b.activities : null };
  } catch (e) { return { ok: false, error: 'Could not read file: ' + e.message }; }
}

/** Merge workouts by id (existing wins unless replace). Returns number added. */
export function mergeWorkouts(state, incoming) {
  const have = new Set(state.workouts.map(w => w.id));
  let added = 0;
  for (const w of incoming) if (!have.has(w.id)) { state.workouts.push(w); have.add(w.id); added++; }
  state.workouts.sort((a, b) => new Date(a.date) - new Date(b.date));
  return added;
}
