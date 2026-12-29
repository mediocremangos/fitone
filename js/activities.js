// One-off, non-gym activities (dirt biking, skiing, walks, swimming, ...) logged by hand from Apple Watch numbers.
// Pure helpers: presets, validation, and the local <-> fitmax_workouts row mapping used by sync.js.
//
// Storage (no schema change): an activity is a row in public.fitmax_workouts with
//   source = 'activity', mode = NULL (the live CHECK only allows mode 'program' | 'auto' | NULL),
//   day_key = NULL, exercises = '[]' (so the fitmax_sets view yields no rows for it),
//   title = activity name, duration_sec, est_calories = active calories, notes,
//   extra.activity = { type, name, day, durationMin, calories, avgHr, effort }.
// Locally activities live in state.activities, never in state.workouts, so progression, the A/B/C rotation
// and Day 4 cardio history never see them.
import { localDayKey } from './engine.js';

export const ACTIVITY_SOURCE = 'activity';
export const ACTIVITY_TYPES = ['Dirt biking', 'Downhill skiing', 'Outdoor walk', 'Hiking', 'Swimming', 'Biking', 'Snowmobiling', 'Kayaking', 'Other'];
export const ACTIVITY_ICONS = {
  'Dirt biking': '🏍', 'Downhill skiing': '⛷', 'Outdoor walk': '🚶', 'Hiking': '🥾', 'Swimming': '🏊',
  'Biking': '🚴', 'Snowmobiling': '🛷', 'Kayaking': '🛶', 'Other': '➕',
};

const iso = t => (t == null ? null : new Date(t).toISOString());
const numOrNull = v => { if (v == null || v === '') return null; const n = Number(v); return isFinite(n) ? n : null; };

export const isActivity = a => !!a && (a.kind === 'activity' || a.source === ACTIVITY_SOURCE);
export const isActivityRow = r => !!r && (r.source === ACTIVITY_SOURCE || !!(r.extra && typeof r.extra === 'object' && r.extra.activity));

/** ISO timestamp for a local calendar day (noon local, so the day never shifts across time zones). */
export function dayToIso(day) {
  const [y, m, d] = String(day).split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0).toISOString();
}

export function activityName(a) {
  if (a.type === 'Other') return String(a.name || '').trim() || 'Other activity';
  return a.type || String(a.name || '').trim() || 'Activity';
}

/** Canonical local shape (fixed keys, so sync fingerprints are stable across a round trip). */
export function normalizeActivity(a) {
  const day = a.day || localDayKey(a.date || new Date());
  const type = ACTIVITY_TYPES.includes(a.type) ? a.type : (a.type ? 'Other' : 'Other');
  const name = type === 'Other' ? (String(a.name || (a.type && a.type !== 'Other' ? a.type : '') || '').trim() || 'Other activity') : type;
  return {
    id: String(a.id), kind: 'activity', source: ACTIVITY_SOURCE,
    day, date: a.date ? iso(a.date) : dayToIso(day),
    type, name,
    durationMin: numOrNull(a.durationMin),
    calories: numOrNull(a.calories),
    avgHr: numOrNull(a.avgHr),
    effort: numOrNull(a.effort),
    notes: a.notes ? String(a.notes) : '',
  };
}

/** Validate form values. Returns { ok, errors: {field: msg}, activity } */
export function validateActivityForm(f, { id, now = new Date() } = {}) {
  const errors = {};
  const type = f.type;
  if (!type || !ACTIVITY_TYPES.includes(type)) errors.type = 'Pick an activity.';
  const custom = String(f.name || '').trim();
  if (type === 'Other' && !custom) errors.name = 'Name the activity.';
  const day = String(f.day || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || isNaN(new Date(day + 'T12:00:00'))) errors.day = 'Pick a date.';
  const dur = numOrNull(f.durationMin);
  if (dur == null || dur <= 0 || dur > 24 * 60) errors.durationMin = 'Enter the minutes (1–1440).';
  const cal = numOrNull(f.calories);
  if (f.calories !== '' && f.calories != null && (cal == null || cal < 0 || cal > 20000)) errors.calories = 'Calories look off.';
  const hr = numOrNull(f.avgHr);
  if (f.avgHr !== '' && f.avgHr != null && (hr == null || hr < 20 || hr > 250)) errors.avgHr = 'Heart rate looks off.';
  const eff = numOrNull(f.effort);
  if (f.effort !== '' && f.effort != null && (eff == null || eff < 1 || eff > 10)) errors.effort = 'Effort is 1–10.';
  if (Object.keys(errors).length) return { ok: false, errors };
  const activity = normalizeActivity({
    id: id || 'act-' + now.getTime().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
    day, date: dayToIso(day), type, name: type === 'Other' ? custom : type,
    durationMin: Math.round(dur * 10) / 10, calories: cal == null ? null : Math.round(cal), avgHr: hr == null ? null : Math.round(hr),
    effort: eff == null ? null : Math.round(eff), notes: String(f.notes || '').trim(),
  });
  return { ok: true, errors, activity };
}

export function formFromActivity(a) {
  const n = normalizeActivity(a);
  return { type: n.type, name: n.type === 'Other' ? n.name : '', day: n.day, durationMin: n.durationMin ?? '', calories: n.calories ?? '', avgHr: n.avgHr ?? '', effort: n.effort ?? '', notes: n.notes };
}

/** Local activity -> fitmax_workouts row. */
export function toActivityRow(a, userId, updatedAt, deleted = false) {
  const n = normalizeActivity(a);
  return {
    user_id: userId, id: n.id,
    started_at: iso(n.date),
    ended_at: n.durationMin != null ? new Date(Date.parse(n.date) + n.durationMin * 60000).toISOString() : null,
    source: ACTIVITY_SOURCE, mode: null, day_key: null, title: n.name, emphasis: null,
    duration_sec: n.durationMin != null ? Math.round(n.durationMin * 60) : null,
    duration_estimated: false,
    total_sets: 0, total_reps: 0, total_volume_lb: 0,
    est_calories: n.calories != null ? Math.round(n.calories) : null,
    exercise_count: 0, exercises: [],
    notes: n.notes || null,
    extra: { activity: { type: n.type, name: n.name, day: n.day, date: n.date, durationMin: n.durationMin, calories: n.calories, avgHr: n.avgHr, effort: n.effort } },
    deleted: !!deleted, updated_at: iso(updatedAt),
  };
}

/** fitmax_workouts row -> local activity. */
export function fromActivityRow(r) {
  const x = (r.extra && r.extra.activity) || {};
  return normalizeActivity({
    id: r.id,
    day: x.day || (r.started_at ? localDayKey(r.started_at) : undefined),
    date: x.date || iso(r.started_at),
    type: x.type || r.title, name: x.name || r.title,
    durationMin: x.durationMin != null ? x.durationMin : (r.duration_sec != null ? Number(r.duration_sec) / 60 : null),
    calories: x.calories != null ? x.calories : (r.est_calories != null ? Number(r.est_calories) : null),
    avgHr: x.avgHr, effort: x.effort,
    notes: r.notes || '',
  });
}

export function sortActivitiesNewest(list) {
  return [...(list || [])].sort((a, b) => (b.day || '').localeCompare(a.day || '') || String(b.id).localeCompare(String(a.id)));
}

/** Plain-text summary of one activity, clearly labeled. */
export function buildActivityShareText(a) {
  const n = normalizeActivity(a);
  const d = new Date(n.date);
  const bits = [];
  if (n.durationMin != null) bits.push(n.durationMin + ' min');
  if (n.calories != null) bits.push(n.calories + ' active kcal');
  if (n.avgHr != null) bits.push('avg HR ' + n.avgHr);
  if (n.effort != null) bits.push('effort ' + n.effort + '/10');
  const lines = ['FitMax activity · ' + d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }), n.name + (bits.length ? ' — ' + bits.join(' · ') : '')];
  if (n.notes) { lines.push(''); lines.push('Notes: ' + n.notes); }
  return lines.join('\n');
}
