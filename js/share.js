// Plain-text workout summary Jake can paste to his coach.
import { exInfo, BY_ID } from './library.js';
import { fmtDur, fmtNum, findPRs } from './engine.js';
import { PROGRAM } from './program.js';

export function dayLabel(w) {
  if (w.program && PROGRAM.days[w.program.day]) {
    const d = PROGRAM.days[w.program.day];
    return w.program.day === 'D' ? 'Day 4 (cardio)' : `Day ${w.program.day} (${d.focus})`;
  }
  const em = { push: 'Push focus', pull: 'Pull focus', legs: 'Leg focus' }[w.emphasis];
  return em ? `Auto full body · ${em}` : 'Workout';
}

const perHand = info => info.equip === 'dumbbell' && !info.single;

/** One exercise's sets as a short string: "5×135, 5×135" / "45s, 45s" / "40 yd × 50 lb/hand ×3" / "Medium · 5 pushes". */
export function setsText(e) {
  const info = exInfo(e.exId, e.name);
  const sets = e.sets.filter(s => !s.warmup && s.done !== false);
  if (!sets.length) return '—';
  if (info.kind === 'timed') return sets.map(s => `${Math.round(s.duration || 0)}s` + (s.weight ? ` @ ${fmtNum(s.weight)} lb` : '')).join(', ');
  if (info.kind === 'carry') {
    const w = sets[0].weight, d = sets[0].distance, same = sets.every(s => s.weight === w && s.distance === d);
    return same ? `${fmtNum(d || 0)} yd × ${fmtNum(w || 0)} lb/hand ×${sets.length}` : sets.map(s => `${fmtNum(s.distance || 0)} yd × ${fmtNum(s.weight || 0)} lb/hand`).join(', ');
  }
  if (info.kind === 'sled') {
    const lengths = sets.reduce((a, s) => a + (s.lengths || 1), 0), settings = [...new Set(sets.map(s => s.setting || '?'))];
    return `${settings.join('/')} setting · ${sets.length} push${sets.length === 1 ? '' : 'es'} · ${lengths} length${lengths === 1 ? '' : 's'}`;
  }
  if (info.kind === 'walk') return sets.map(s => `${fmtDur(s.duration)}${s.incline ? ` @ ${fmtNum(s.incline)}% incline` : ''}${s.speed ? `, ${fmtNum(s.speed)} mph` : ''}`).join('; ');
  if (info.kind === 'cardio') return sets.map(s => `${fmtDur(s.duration)}${s.level ? `, level ${fmtNum(s.level)}` : ''}${s.incline ? `, ${fmtNum(s.incline)}% incline` : ''}`).join('; ');
  const unit = perHand(info) ? '/hand' : '';
  return sets.map(s => `${s.reps}${s.weight ? `×${fmtNum(s.weight)}${unit}` : ' reps'}`).join(', ') + (sets.every(s => !s.weight) ? ' (bodyweight)' : '');
}

/** Build the text. ctx = {workouts (all incl. this one), weightLog, settings} */
export function buildShareText(w, ctx) {
  const d = new Date(w.date);
  const lines = [];
  lines.push(`FitMax workout · ${d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}`);
  lines.push(`${dayLabel(w)} — ${w.durationEstimated ? '~' : ''}${fmtDur(w.durationSec)} · ${w.calories} kcal (est.)`);
  const log = [...(ctx.weightLog || [])].sort((a, b) => new Date(a.date) - new Date(b.date));
  const latest = log.length ? log[log.length - 1] : null;
  const bw = latest ? latest.lb : ctx.settings && ctx.settings.bodyWeightLb;
  if (bw) lines.push(`Body weight: ${fmtNum(bw)} lb${latest ? ' (' + new Date(latest.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ')' : ''}`);
  lines.push('');
  for (const e of w.exercises) {
    lines.push(`${e.label ? e.label + ' ' : ''}${e.name}: ${setsText(e)}`);
    e.sets.forEach((st, i) => { const n = String(st.note ?? '').trim(); if (n) lines.push(`   ↳ set ${i + 1} note: ${n}`); });
  }
  const wn = String(w.notes ?? '').trim();
  if (wn) { lines.push(''); lines.push('Workout notes: ' + wn); }
  const prs = findPRs(w, ctx.workouts || []);
  lines.push('');
  lines.push(prs.length ? 'New PRs: ' + prs.join('; ') : 'New PRs: none this time');
  return lines.join('\n');
}
