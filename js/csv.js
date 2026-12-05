// Robust Fitbod CSV import. Handles BOM, , ; or tab delimiters, quoted fields, padded values, header variants
// (Weight(kg) / Weight (lbs) / weight ...), several date formats, kg->lb conversion and name mapping.
import { mapExerciseName, exInfo, slug, normName, BY_ID } from './library.js';
import { estimateSeconds, workoutCalories, inferEmphasis, DEFAULT_SETTINGS, roundTo } from './engine.js';

export const KG_TO_LB = 2.2046226218;

export function parseCSV(text) {
  text = String(text).replace(/^\uFEFF/, '');
  // detect delimiter from header line
  const first = text.split(/\r?\n/, 1)[0] || '';
  const delim = [',', ';', '\t'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.some(x => x.trim() !== '')) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some(x => x.trim() !== '')) rows.push(row);
  return rows;
}

const HEADERS = {
  date: ['date', 'datetime', 'workoutdate', 'time', 'timestamp', 'day'],
  exercise: ['exercise', 'exercisename', 'name', 'movement'],
  reps: ['reps', 'repetitions', 'rep'],
  weightkg: ['weightkg', 'kg', 'weightkgs'],
  weightlb: ['weightlb', 'weightlbs', 'lb', 'lbs', 'weightpounds'],
  weight: ['weight', 'load'],
  duration: ['durations', 'duration', 'durationsec', 'durationseconds', 'seconds', 'time_s'],
  distance: ['distancem', 'distance', 'distancemeters'],
  incline: ['incline', 'grade'],
  resistance: ['resistance', 'level'],
  warmup: ['iswarmup', 'warmup'],
  note: ['note', 'notes'],
  multiplier: ['multiplier'],
};

function mapHeaders(headerRow) {
  const map = {};
  headerRow.forEach((h, i) => {
    const k = String(h).toLowerCase().replace(/[^a-z0-9_]/g, '');
    for (const [field, names] of Object.entries(HEADERS)) if (names.includes(k) && map[field] === undefined) map[field] = i;
  });
  return map;
}

export function parseDate(s) {
  s = String(s).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i);
  if (m) {
    const [, y, mo, d, h = '12', mi = '00', se = '00', tz] = m;
    let zone = 'Z';
    if (tz) zone = tz.toUpperCase() === 'Z' ? 'Z' : tz.replace(/^([+-]\d{2}):?(\d{2})$/, '$1:$2');
    else if (m[4] !== undefined) zone = null; // local time, no zone
    const iso = `${y}-${mo}-${d}T${h}:${mi}:${se}` + (zone || '');
    const t = new Date(iso);
    if (!isNaN(t)) return t;
  }
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?$/i);
  if (m) {
    let [, a, b, y, h = '12', mi = '0', se = '0', ap] = m;
    y = +y < 100 ? 2000 + +y : +y;
    h = +h; if (ap) { if (/pm/i.test(ap) && h < 12) h += 12; if (/am/i.test(ap) && h === 12) h = 0; }
    const t = new Date(y, +a - 1, +b, h, +mi, +se); // US month/day order
    if (!isNaN(t)) return t;
  }
  const t = new Date(s);
  return isNaN(t) ? null : t;
}

const num = v => { const n = parseFloat(String(v ?? '').trim()); return isNaN(n) ? 0 : n; };

/**
 * Parse Fitbod-style CSV text into FitOne workouts.
 * opts: {bodyWeightLb, defaultUnit: 'kg'|'lb' (for a bare "Weight" column; Fitbod exports kg)}
 */
export function parseFitbodCSV(text, opts = {}) {
  const settings = { ...DEFAULT_SETTINGS, bodyWeightLb: opts.bodyWeightLb || DEFAULT_SETTINGS.bodyWeightLb };
  const rows = parseCSV(text);
  const result = { workouts: [], stats: { rows: 0, skipped: 0, sets: 0 }, unknown: {}, mapped: {}, warnings: [], unit: 'kg' };
  if (rows.length < 2) { result.warnings.push('No data rows found.'); return result; }
  const hm = mapHeaders(rows[0]);
  if (hm.date === undefined || hm.exercise === undefined) { result.warnings.push('Could not find Date and Exercise columns.'); return result; }
  let unit = opts.defaultUnit || 'kg', wcol;
  if (hm.weightkg !== undefined) { wcol = hm.weightkg; unit = 'kg'; }
  else if (hm.weightlb !== undefined) { wcol = hm.weightlb; unit = 'lb'; }
  else { wcol = hm.weight; const hdr = String(rows[0][wcol] || '').toLowerCase(); if (/lb|pound/.test(hdr)) unit = 'lb'; else if (/kg/.test(hdr)) unit = 'kg'; }
  result.unit = unit;
  const factor = unit === 'kg' ? KG_TO_LB : 1;

  const groups = new Map(); // key -> {date, rows[]}
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const get = f => (hm[f] === undefined ? '' : (row[hm[f]] ?? '').toString().trim());
    const name = get('exercise');
    const date = parseDate(get('date'));
    if (!name || !date) { result.stats.skipped++; continue; }
    result.stats.rows++;
    const dateStr = get('date');
    const hasTime = /\d{1,2}:\d{2}/.test(dateStr);
    const key = hasTime ? dateStr : 'd' + date.toISOString().slice(0, 10);
    if (!groups.has(key)) groups.set(key, { key, date, rows: [] });
    groups.get(key).rows.push({
      name, reps: Math.round(num(get('reps'))), weightRaw: wcol === undefined ? 0 : num(row[wcol]),
      duration: num(get('duration')), distance: num(get('distance')), incline: num(get('incline')), resistance: num(get('resistance')),
      warmup: /^(true|1|yes|y)$/i.test(get('warmup')), note: get('note'),
    });
  }

  for (const g of [...groups.values()].sort((a, b) => a.date - b.date)) {
    const exMap = new Map();
    for (const r of g.rows) {
      let id = mapExerciseName(r.name);
      if (id) result.mapped[r.name] = id;
      else { id = 'custom:' + slug(r.name); result.unknown[r.name] = (result.unknown[r.name] || 0) + 1; }
      const info = exInfo(id, r.name);
      if (!exMap.has(id)) exMap.set(id, { exId: id, name: BY_ID[id] ? BY_ID[id].name : r.name, sets: [] });
      const set = { done: true };
      const w = r.weightRaw * factor;
      const isTimed = r.duration > 0 && r.reps === 0;
      if (isTimed) {
        set.duration = Math.round(r.duration);
        if (r.incline) set.incline = r.incline;
        if (r.distance) { set.distance = Math.round(r.distance); }
        if (r.resistance) set.resistance = r.resistance;
        if (w > 0) set.weight = roundTo(w, 0.5);
        if (info.kind === 'walk' && r.distance > 0 && r.duration > 0) set.speed = Math.round((r.distance / r.duration) * 2.23694 * 10) / 10;
      } else {
        set.reps = r.reps;
        set.weight = roundTo(w, 0.5);
      }
      if (r.warmup) set.warmup = true;
      if (r.note) set.note = r.note;
      exMap.get(id).sets.push(set);
      result.stats.sets++;
    }
    const w = {
      id: 'fb-' + g.key.replace(/[^0-9A-Za-z]/g, ''), date: g.date.toISOString(), source: 'fitbod',
      exercises: [...exMap.values()],
    };
    w.emphasis = inferEmphasis(w);
    w.durationSec = Math.round(estimateSeconds(w.exercises.map(e => ({ ...e, rest: exInfo(e.exId).rest })), settings));
    w.durationEstimated = true;
    w.calories = workoutCalories(w, settings);
    result.workouts.push(w);
  }
  return result;
}
