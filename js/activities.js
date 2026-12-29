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
  'Dirt biking': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 1 64 43.5" width="1.35em" height="1em" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false" style="display:block;margin:auto"><circle cx="13" cy="32.5" r="8.3" stroke-width="2.8"/><path d="M21.8 32.5L23.6 32.5M20.62 36.9L22.18 37.8M17.4 40.12L18.3 41.68M13 41.3L13 43.1M8.6 40.12L7.7 41.68M5.38 36.9L3.82 37.8M4.2 32.5L2.4 32.5M5.38 28.1L3.82 27.2M8.6 24.88L7.7 23.32M13 23.7L13 21.9M17.4 24.88L18.3 23.32M20.62 28.1L22.18 27.2" stroke-width="2.6" stroke-linecap="butt"/><circle cx="50" cy="32.5" r="8.3" stroke-width="2.8"/><path d="M58.8 32.5L60.6 32.5M57.62 36.9L59.18 37.8M54.4 40.12L55.3 41.68M50 41.3L50 43.1M45.6 40.12L44.7 41.68M42.38 36.9L40.82 37.8M41.2 32.5L39.4 32.5M42.38 28.1L40.82 27.2M45.6 24.88L44.7 23.32M50 23.7L50 21.9M54.4 24.88L55.3 23.32M57.62 28.1L59.18 27.2" stroke-width="2.6" stroke-linecap="butt"/><path fill="currentColor" fill-rule="evenodd" stroke="none" d="M1.5 11.8c9.5 2 18.5 3.2 27.5 3l8.5-6.3 7 2.3-4.7 10.5-6.8 5.4 2.2 3.2-2.4 6.3H25l-2-4.2 1-3.2-5.3-7.3c-5.5-3-11-4.1-17.2-4.8zm26.5 7.5 1.8 3.7 4.3-.2 4.4-5.6z"/><path d="M50 32.5 42.5 7.5 41 3.5"/><path d="M35 4h11"/><path d="M40.5 17.2c6-2.2 13.5-1.8 21.5 1.5" stroke-width="3.2"/><path d="M13 32.5h12"/></svg>', 'Downhill skiing': '⛷', 'Outdoor walk': '🚶', 'Hiking': '🥾', 'Swimming': '🏊',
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

/** Split a stored total into the two form fields. */
export function splitActivityDuration(total) {
  if (total == null || total === '') return { hours: '', minutes: '' };
  const n = Number(total);
  if (!isFinite(n) || n < 0) return { hours: '', minutes: '' };
  const hours = Math.floor(n / 60);
  const minutes = Math.round((n - hours * 60) * 10) / 10;
  return { hours: String(hours), minutes: String(minutes) };
}

/** 185 -> "3 h 05 min", 45 -> "45 min". */
export function formatActivityDuration(total) {
  const n = Number(total);
  if (n < 60) return String(Math.round(n * 10) / 10) + ' min';
  const { hours, minutes } = splitActivityDuration(n);
  return hours + ' h ' + (Number(minutes) < 10 ? '0' : '') + minutes + ' min';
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
  let dur = numOrNull(f.durationMin);
  const split = 'hours' in f || 'minutes' in f;
  if (split) {
    const hs = String(f.hours ?? '').trim(), ms = String(f.minutes ?? '').trim();
    const h = hs === '' ? 0 : Number(hs), m = ms === '' ? 0 : Number(ms);
    dur = h * 60 + m;
    const unchanged = f.originalDurationMin != null && hs === splitActivityDuration(f.originalDurationMin).hours && ms === splitActivityDuration(f.originalDurationMin).minutes;
    if (!unchanged) {
      if (hs !== '' && !/^\d+$/.test(hs)) errors.durationMin = 'Enter hours as a whole number, 0 or more.';
      else if (ms !== '' && !/^(\d+(\.\d*)?|\.\d+)$/.test(ms)) errors.durationMin = 'Enter minutes from 0 to 59.';
      else if (m > 59) errors.durationMin = 'Minutes must be between 0 and 59. For longer times, add to Hours.';
      else if (dur <= 0 || Math.round(dur * 10) <= 0) errors.durationMin = 'Enter a time greater than 0.';
      else if (dur > 24 * 60) errors.durationMin = 'Enter a time of 24 hours or less.';
    } else dur = Number(f.originalDurationMin);
  } else if (dur == null || dur <= 0 || dur > 24 * 60) errors.durationMin = 'Enter the minutes (1–1440).';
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
  return { type: n.type, name: n.type === 'Other' ? n.name : '', day: n.day, durationMin: n.durationMin ?? '', ...splitActivityDuration(n.durationMin), originalDurationMin: n.durationMin, calories: n.calories ?? '', avgHr: n.avgHr ?? '', effort: n.effort ?? '', notes: n.notes };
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
  if (n.durationMin != null) bits.push(formatActivityDuration(n.durationMin));
  if (n.calories != null) bits.push(n.calories + ' active kcal');
  if (n.avgHr != null) bits.push('avg HR ' + n.avgHr);
  if (n.effort != null) bits.push('effort ' + n.effort + '/10');
  const lines = ['FitMax activity · ' + d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }), n.name + (bits.length ? ' — ' + bits.join(' · ') : '')];
  if (n.notes) { lines.push(''); lines.push('Notes: ' + n.notes); }
  return lines.join('\n');
}
