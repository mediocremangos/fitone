// Exercise library for FitOne. Weights in lbs.
// kind: 'reps' (weighted), 'bw' (bodyweight, optional added weight), 'timed' (hold/carry), 'walk' (treadmill), 'cardio' (other, history only)
// role: slot the generator uses. group: push | pull | legs | core | cardio  (for emphasis + recovery)

export const MUSCLES = ['quads', 'hams', 'glutes', 'calves', 'chest', 'shoulders', 'triceps', 'back', 'biceps', 'core', 'forearms'];

export const GROUP_MUSCLES = {
  push: ['chest', 'shoulders', 'triceps'],
  pull: ['back', 'biceps'],
  legs: ['quads', 'hams', 'glutes', 'calves'],
};

const DB = 'dumbbell', BB = 'barbell', CB = 'cable', MC = 'machine', BW = 'bodyweight';

// helper to build entries with sensible defaults
function ex(id, name, o) {
  return Object.assign({
    id, name, aliases: [], kind: 'reps', range: [8, 12], sets: 3, inc: 5, start: 20,
    rest: 60, main: false, gen: true, muscles: [], secondary: [], equip: DB, role: 'accessory', group: 'push', zone: 'dumbbells',
  }, o);
}

export const EXERCISES = [
  // ---------- LEGS: squat / quad ----------
  ex('leg_press', 'Leg Press', { aliases: ['leg press'], equip: MC, role: 'squat', group: 'legs', muscles: ['quads', 'glutes'], main: true, range: [8, 12], inc: 10, start: 180, rest: 90 }),
  ex('machine_leg_press', 'Leg Press (Plate Machine)', { aliases: ['machine leg press'], equip: MC, role: 'squat', group: 'legs', muscles: ['quads', 'glutes'], main: true, range: [8, 12], inc: 10, start: 120, rest: 90 }),
  ex('db_squat', 'Dumbbell Squat', { aliases: ['dumbbell squat', 'db squat'], role: 'squat', group: 'legs', muscles: ['quads', 'glutes'], main: true, range: [8, 12], inc: 5, start: 40, rest: 75 }),
  ex('back_squat', 'Barbell Back Squat', { aliases: ['back squat', 'barbell squat', 'barbell back squat', 'squat'], equip: BB, role: 'squat', group: 'legs', muscles: ['quads', 'glutes'], main: true, range: [6, 10], inc: 5, start: 95, rest: 120 }),
  ex('db_lunge', 'Dumbbell Lunge', { aliases: ['dumbbell lunge', 'lunge', 'dumbbell lunges'], role: 'squat', group: 'legs', muscles: ['quads', 'glutes'], main: true, range: [8, 12], inc: 5, start: 30, rest: 75 }),
  ex('goblet_squat', 'Goblet Squat', { aliases: ['goblet squat', 'dumbbell goblet squat', 'db goblet squat'], role: 'squat', group: 'legs', muscles: ['quads', 'glutes'], secondary: ['core'], main: true, range: [8, 12], inc: 5, start: 50, rest: 75, met: 5.0, single: true }),
  ex('walking_lunge', 'Walking Lunge', { aliases: ['walking lunge', 'walking lunges', 'dumbbell walking lunge', 'bodyweight walking lunge'], equip: DB, kind: 'bw', role: 'squat2', group: 'legs', muscles: ['quads', 'glutes'], range: [16, 30], inc: 5, start: 0, sets: 2, rest: 45, met: 5.0, repLabel: 'steps' }),
  ex('wall_sit', 'Wall Sit', { aliases: ['wall sit', 'wall sits'], equip: BW, kind: 'timed', role: 'squat2', group: 'legs', muscles: ['quads'], range: [30, 90], sets: 2, start: 45, rest: 45, timedStep: 5, met: 3.5 }),
  ex('leg_extension', 'Leg Extension', { aliases: ['leg extension', 'machine leg extension'], equip: MC, role: 'squat2', group: 'legs', muscles: ['quads'], range: [10, 15], inc: 5, start: 60, rest: 60 }),
  // ---------- LEGS: hinge / hamstrings ----------
  ex('db_rdl', 'Dumbbell Romanian Deadlift', { aliases: ['dumbbell romanian deadlift', 'romanian deadlift', 'dumbbell rdl', 'rdl'], role: 'hinge', group: 'legs', muscles: ['hams', 'glutes'], secondary: ['back'], main: true, range: [8, 12], inc: 5, start: 45, rest: 75 }),
  ex('trap_bar_deadlift', 'Trap Bar Deadlift', { aliases: ['trap bar deadlift', 'hex bar deadlift', 'trap-bar deadlift', 'trap bar'], equip: BB, role: 'hinge', group: 'legs', muscles: ['hams', 'glutes', 'quads'], secondary: ['back'], main: true, range: [5, 8], inc: 5, start: 135, rest: 120, met: 6.0, basedOn: ['deadlift', 0.95] }),
  ex('deadlift', 'Barbell Deadlift', { aliases: ['deadlift', 'barbell deadlift', 'conventional deadlift'], equip: BB, role: 'hinge', group: 'legs', muscles: ['hams', 'glutes', 'back'], main: true, range: [5, 8], inc: 5, start: 135, rest: 120, met: 6.0 }),
  ex('seated_leg_curl', 'Seated Leg Curl', { aliases: ['seated leg curl', 'leg curl', 'machine leg curl'], equip: MC, role: 'hinge2', group: 'legs', muscles: ['hams'], range: [10, 15], inc: 5, start: 70, rest: 60 }),
  ex('lying_leg_curl', 'Lying Leg Curl', { aliases: ['lying hamstrings curl', 'lying leg curl', 'lying hamstring curl'], equip: MC, role: 'hinge2', group: 'legs', muscles: ['hams'], range: [10, 15], inc: 5, start: 60, rest: 60 }),
  ex('back_extension', 'Back Extension', { aliases: ['back extensions', 'back extension', 'seated back extension', 'hyperextension'], equip: BW, kind: 'bw', role: 'hinge2', group: 'legs', muscles: ['back', 'glutes', 'hams'], range: [10, 15], inc: 5, start: 0, rest: 60 }),
  ex('calf_press', 'Calf Press', { aliases: ['calf press', 'seated calf raise', 'standing calf raise', 'calf raise'], equip: MC, role: 'calves', group: 'legs', muscles: ['calves'], range: [12, 20], inc: 10, start: 100, rest: 45 }),

  // ---------- PUSH ----------
  ex('db_bench', 'Dumbbell Bench Press', { aliases: ['dumbbell bench press', 'dumbbell bench', 'db bench'], role: 'hpush', group: 'push', muscles: ['chest'], secondary: ['shoulders', 'triceps'], main: true, range: [8, 12], inc: 5, start: 45, rest: 90 }),
  ex('bb_bench', 'Barbell Bench Press', { aliases: ['barbell bench press', 'bench press', 'barbell bench'], equip: BB, role: 'hpush', group: 'push', muscles: ['chest'], secondary: ['shoulders', 'triceps'], main: true, range: [6, 10], inc: 5, start: 115, rest: 120 }),
  ex('db_incline', 'Incline Dumbbell Press', { aliases: ['dumbbell incline bench press', 'incline dumbbell press', 'incline dumbbell bench press'], role: 'hpush', group: 'push', muscles: ['chest', 'shoulders'], secondary: ['triceps'], main: true, range: [8, 12], inc: 5, start: 40, rest: 90, basedOn: ['db_bench', 0.85] }),
  ex('bb_incline', 'Incline Barbell Press', { aliases: ['barbell incline bench press', 'incline barbell bench press', 'incline bench press'], equip: BB, role: 'hpush', group: 'push', muscles: ['chest', 'shoulders'], secondary: ['triceps'], main: true, range: [6, 10], inc: 5, start: 95, rest: 120, basedOn: ['bb_bench', 0.8] }),
  ex('pushup', 'Push-Up', { aliases: ['push up', 'push-up', 'pushup', 'push ups'], equip: BW, kind: 'bw', role: 'hpush', group: 'push', muscles: ['chest'], secondary: ['shoulders', 'triceps', 'core'], range: [10, 25], inc: 5, start: 0, rest: 60 }),
  ex('machine_fly', 'Machine Fly', { aliases: ['machine fly', 'pec deck', 'machine chest fly'], equip: MC, role: 'chest2', group: 'push', muscles: ['chest'], range: [10, 15], inc: 5, start: 60, rest: 60 }),
  ex('db_fly', 'Dumbbell Fly', { aliases: ['dumbbell fly', 'dumbbell chest fly'], role: 'chest2', group: 'push', muscles: ['chest'], range: [10, 15], inc: 2.5, start: 20, rest: 60 }),
  ex('db_shoulder_press', 'Dumbbell Shoulder Press', { aliases: ['dumbbell shoulder press', 'seated dumbbell shoulder press', 'overhead press dumbbell', 'dumbbell overhead press'], role: 'vpush', group: 'push', muscles: ['shoulders'], secondary: ['triceps'], main: true, range: [8, 12], inc: 5, start: 30, rest: 90 }),
  ex('machine_shoulder_press', 'Machine Shoulder Press', { aliases: ['machine shoulder press', 'shoulder press machine'], equip: MC, role: 'vpush', group: 'push', muscles: ['shoulders'], secondary: ['triceps'], main: true, range: [8, 12], inc: 5, start: 70, rest: 90 }),
  ex('dip', 'Dip', { aliases: ['dip', 'dips', 'tricep dip', 'chest dip'], equip: BW, kind: 'bw', role: 'vpush', group: 'push', muscles: ['triceps', 'chest'], secondary: ['shoulders'], main: true, range: [10, 20], inc: 5, start: 0, rest: 75 }),
  ex('tricep_pushdown', 'Cable Tricep Pushdown', { aliases: ['cable tricep pushdown', 'tricep pushdown', 'triceps pushdown'], equip: CB, role: 'triceps', group: 'push', muscles: ['triceps'], range: [10, 15], inc: 5, start: 45, rest: 60 }),
  ex('skullcrusher', 'Dumbbell Skullcrusher', { aliases: ['dumbbell skullcrusher', 'skullcrusher', 'skull crusher', 'lying tricep extension'], role: 'triceps', group: 'push', muscles: ['triceps'], range: [10, 15], inc: 2.5, start: 20, rest: 60 }),
  ex('machine_tricep_ext', 'Machine Tricep Extension', { aliases: ['machine tricep extension', 'tricep extension machine'], equip: MC, role: 'triceps', group: 'push', muscles: ['triceps'], range: [10, 15], inc: 5, start: 50, rest: 60 }),
  ex('db_lateral_raise', 'Dumbbell Lateral Raise', { aliases: ['dumbbell lateral raise', 'lateral raise'], role: 'shoulder', group: 'push', muscles: ['shoulders'], range: [10, 15], inc: 2.5, start: 12, rest: 45 }),
  ex('cable_lateral_raise', 'Cable Lateral Raise', { aliases: ['cable lateral raise'], equip: CB, role: 'shoulder', group: 'push', muscles: ['shoulders'], range: [10, 15], inc: 2.5, start: 10, rest: 45 }),
  ex('db_front_raise', 'Dumbbell Front Raise', { aliases: ['dumbbell front raise', 'front raise'], role: 'shoulder', group: 'push', muscles: ['shoulders'], range: [10, 15], inc: 2.5, start: 15, rest: 45 }),

  // ---------- PULL ----------
  ex('cable_row', 'Seated Cable Row', { aliases: ['cable row', 'seated cable row', 'seated row'], equip: CB, role: 'hpull', group: 'pull', muscles: ['back'], secondary: ['biceps'], main: true, range: [8, 12], inc: 5, start: 100, rest: 90 }),
  ex('db_row', 'One-Arm Dumbbell Row', { aliases: ['dumbbell row', 'one arm dumbbell row', 'one-arm dumbbell row', 'single arm dumbbell row'], role: 'hpull', group: 'pull', muscles: ['back'], secondary: ['biceps'], main: true, range: [8, 12], inc: 5, start: 40, rest: 75 }),
  ex('bb_row', 'Bent-Over Barbell Row', { aliases: ['bent over barbell row', 'barbell row', 'bent over row'], equip: BB, role: 'hpull', group: 'pull', muscles: ['back'], secondary: ['biceps'], main: true, range: [8, 12], inc: 5, start: 85, rest: 120 }),
  ex('machine_row', 'Machine Row', { aliases: ['machine row', 'seated machine row', 'chest supported row'], equip: MC, role: 'hpull', group: 'pull', muscles: ['back'], secondary: ['biceps'], main: true, range: [8, 12], inc: 5, start: 90, rest: 90 }),
  ex('lat_pulldown', 'Lat Pulldown', { aliases: ['lat pulldown', 'lat pull down', 'wide grip lat pulldown'], equip: CB, role: 'vpull', group: 'pull', muscles: ['back'], secondary: ['biceps'], main: true, range: [8, 12], inc: 5, start: 100, rest: 90 }),
  ex('close_pulldown', 'Close-Grip Lat Pulldown', { aliases: ['close grip lat pulldown', 'close-grip lat pulldown', 'neutral grip pulldown'], equip: CB, role: 'vpull', group: 'pull', muscles: ['back'], secondary: ['biceps'], main: true, range: [8, 12], inc: 5, start: 90, rest: 90, basedOn: ['lat_pulldown', 0.9] }),
  ex('pull_up', 'Pull-Up', { aliases: ['pull up', 'pull-up', 'pullup', 'chin up'], equip: BW, kind: 'bw', role: 'vpull', group: 'pull', muscles: ['back'], secondary: ['biceps'], main: true, range: [3, 8], inc: 5, start: 0, rest: 90 }),
  ex('assisted_pull_up', 'Assisted Pull-Up', { aliases: ['assisted pull up', 'assisted pull-up'], equip: MC, gen: false, role: 'vpull', group: 'pull', muscles: ['back'], secondary: ['biceps'], range: [8, 12], inc: 5, start: 50, rest: 90 }),
  ex('db_curl', 'Dumbbell Curl', { aliases: ['dumbbell bicep curl', 'dumbbell curl', 'bicep curl', 'dumbbell biceps curl', 'seated dumbbell curl', 'incline dumbbell curl'], role: 'biceps', group: 'pull', muscles: ['biceps'], range: [8, 12], inc: 2.5, start: 20, rest: 60 }),
  ex('hammer_curl', 'Hammer Curl', { aliases: ['hammer curls', 'hammer curl', 'dumbbell hammer curl'], role: 'biceps', group: 'pull', muscles: ['biceps', 'forearms'], range: [8, 12], inc: 2.5, start: 20, rest: 60 }),
  ex('bb_curl', 'Barbell Curl', { aliases: ['barbell curl', 'ez-bar curl', 'ez bar curl', 'preacher curl'], equip: BB, role: 'biceps', group: 'pull', muscles: ['biceps'], range: [8, 12], inc: 5, start: 50, rest: 60 }),
  ex('db_rear_fly', 'Dumbbell Rear Delt Fly', { aliases: ['dumbbell back fly', 'rear delt fly', 'dumbbell rear delt fly', 'reverse fly'], role: 'rear', group: 'pull', muscles: ['back', 'shoulders'], range: [10, 15], inc: 2.5, start: 15, rest: 45 }),

  // ---------- CORE / FUNCTIONAL ----------
  ex('plank', 'Plank', { aliases: ['plank', 'forearm plank'], equip: BW, kind: 'timed', role: 'core', group: 'core', muscles: ['core'], range: [30, 150], sets: 2, inc: 5, start: 40, rest: 40, timedStep: 5 }),
  ex('side_plank', 'Side Plank', { aliases: ['side plank', 'side plank with knees bent'], equip: BW, kind: 'timed', role: 'core', group: 'core', muscles: ['core'], range: [20, 60], sets: 2, inc: 5, start: 25, rest: 30, timedStep: 5 }),
  ex('russian_twist', 'Russian Twist', { aliases: ['russian twist'], equip: DB, role: 'core', group: 'core', muscles: ['core'], range: [12, 20], inc: 2.5, start: 10, rest: 40 }),
  ex('crunches', 'Crunches', { aliases: ['crunches', 'crunch', 'sit up', 'situp'], equip: BW, kind: 'bw', role: 'core', group: 'core', muscles: ['core'], range: [12, 25], inc: 5, start: 0, rest: 40 }),
  ex('bicycle_crunch', 'Bicycle Crunch', { aliases: ['bicycle crunch', 'bicycle crunches'], equip: BW, kind: 'bw', role: 'core', group: 'core', muscles: ['core'], range: [16, 30], inc: 5, start: 0, rest: 40 }),
  ex('cable_crunch', 'Cable Crunch', { aliases: ['cable crunch', 'kneeling cable crunch'], equip: CB, role: 'core', group: 'core', muscles: ['core'], range: [10, 15], inc: 5, start: 50, rest: 45 }),
  ex('farmer_carry', "Farmer's Carry", { aliases: ["farmer's carry", 'farmers carry', 'farmer carry', 'farmers walk', "farmer's walk", 'farmer walk'], equip: DB, kind: 'carry', role: 'core', group: 'core', muscles: ['forearms', 'core', 'back'], secondary: ['shoulders'], main: true, range: [30, 60], sets: 3, inc: 5, start: 50, rest: 60, distance: 40, met: 5.5 }),
  ex('sled_push', 'Sled Push', { aliases: ['sled push', 'prowler push', 'sled'], equip: MC, kind: 'sled', gen: false, role: 'conditioning', group: 'legs', muscles: ['quads', 'glutes', 'calves'], sets: 4, rest: 60, met: 8.0 }),

  // ---------- CARDIO ----------
  ex('walk_treadmill', 'Incline Treadmill Walk', { aliases: ['walking - treadmill', 'walking', 'treadmill walk', 'incline walk', 'walk'], equip: 'treadmill', kind: 'walk', role: 'walk', group: 'cardio', muscles: ['calves', 'glutes'], range: [300, 720], sets: 1, rest: 0 }),
  ex('run_treadmill', 'Treadmill Run', { aliases: ['running - treadmill', 'running', 'treadmill run'], equip: 'treadmill', kind: 'cardio', gen: false, role: 'cardio', group: 'cardio', muscles: [], sets: 1 }),
  ex('cycling', 'Stationary Bike', { aliases: ['cycling - stationary', 'cycling', 'stationary bike', 'bike', 'exercise bike', 'spin bike'], equip: MC, kind: 'cardio', bike: true, met: 6.8, gen: false, role: 'cardio', group: 'cardio', muscles: [], sets: 1 }),
  ex('high_knee', 'High Knees', { aliases: ['high knee', 'high knees'], equip: BW, kind: 'cardio', gen: false, role: 'cardio', group: 'cardio', muscles: [], sets: 1 }),
  ex('jumping_jack', 'Jumping Jacks', { aliases: ['jumping jack', 'jumping jacks'], equip: BW, kind: 'cardio', gen: false, role: 'cardio', group: 'cardio', muscles: [], sets: 1 }),
  ex('box_jump', 'Box Jump', { aliases: ['box jump', 'box jumps'], equip: BW, kind: 'bw', gen: false, role: 'cardio', group: 'legs', muscles: ['quads'], range: [5, 10], start: 0, sets: 3 }),
  ex('superman', 'Superman', { aliases: ['superman'], equip: BW, kind: 'bw', gen: false, role: 'core', group: 'core', muscles: ['back'], range: [10, 15], start: 0 }),
];


// Gym zones at Jake's FitOne: main floor left-to-right, then the side room, then upstairs.
export const ZONES = {
  racks:     { id: 'racks',     name: 'Racks' },
  machines:  { id: 'machines',  name: 'Machines' },
  cables:    { id: 'cables',    name: 'Cables' },
  dumbbells: { id: 'dumbbells', name: 'Dumbbells' },
  side:      { id: 'side',      name: 'Side room' },
  upstairs:  { id: 'upstairs',  name: 'Upstairs' },
  any:       { id: 'any',       name: 'Floor' },   // bodyweight core: attach to the lift it is paired with
};
/** Floor path after coming downstairs from the warm-up: left to right, then the side room. Upstairs is only at the start/end. */
export const ZONE_WALK_ORDER = ['racks', 'machines', 'cables', 'dumbbells', 'side'];

const ZONE_OF = {
  // Zone 1 Racks: pull-up bars, barbell bench, squat racks (deadlift / trap bar too)
  pull_up: 'racks', bb_bench: 'racks', bb_incline: 'racks', back_squat: 'racks',
  deadlift: 'racks', trap_bar_deadlift: 'racks', bb_row: 'racks', bb_curl: 'racks', pushup: 'racks',
  // Zone 2 Machines
  leg_press: 'machines', machine_leg_press: 'machines', leg_extension: 'machines',
  seated_leg_curl: 'machines', lying_leg_curl: 'machines', calf_press: 'machines',
  machine_fly: 'machines', machine_shoulder_press: 'machines', machine_row: 'machines',
  machine_tricep_ext: 'machines', assisted_pull_up: 'machines', back_extension: 'machines',
  // Zone 3 Cables
  cable_row: 'cables', lat_pulldown: 'cables', close_pulldown: 'cables',
  tricep_pushdown: 'cables', cable_lateral_raise: 'cables', cable_crunch: 'cables',
  // Zone 4 Dumbbells + benches (dips station and farmer-carry start here)
  db_bench: 'dumbbells', db_incline: 'dumbbells', db_row: 'dumbbells', db_shoulder_press: 'dumbbells',
  db_rdl: 'dumbbells', db_squat: 'dumbbells', db_lunge: 'dumbbells', dip: 'dumbbells',
  farmer_carry: 'dumbbells', db_fly: 'dumbbells', db_curl: 'dumbbells', hammer_curl: 'dumbbells',
  db_lateral_raise: 'dumbbells', db_front_raise: 'dumbbells', db_rear_fly: 'dumbbells',
  skullcrusher: 'dumbbells', russian_twist: 'dumbbells',
  // Side room: kettlebells / goblet squat, open floor
  goblet_squat: 'side', walking_lunge: 'side', wall_sit: 'side',
  box_jump: 'side', jumping_jack: 'side', high_knee: 'side',
  // Upstairs: treadmills, bike, sled
  walk_treadmill: 'upstairs', run_treadmill: 'upstairs', cycling: 'upstairs', sled_push: 'upstairs',
  // Bodyweight core can attach to any zone
  plank: 'any', side_plank: 'any', crunches: 'any', bicycle_crunch: 'any', superman: 'any',
};

for (const e of EXERCISES) {
  if (!ZONE_OF[e.id]) throw new Error('missing zone for ' + e.id);
  e.zone = ZONE_OF[e.id];
}

export function zoneOf(id) {
  if (BY_ID[id]) return BY_ID[id].zone;
  return ZONE_OF[id] || 'dumbbells';
}
export function zoneName(z) { return (ZONES[z] || {}).name || z; }

export const BY_ID = Object.fromEntries(EXERCISES.map(e => [e.id, e]));

export function normName(s) {
  return String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
}

const ALIAS = new Map();
for (const e of EXERCISES) {
  ALIAS.set(normName(e.name), e.id);
  for (const a of e.aliases) ALIAS.set(normName(a), e.id);
}

export function slug(s) { return normName(s).replace(/ /g, '_') || 'unknown'; }

/** Map a free-form exercise name to a library id, or null. Tolerates word order for "X Dumbbell"/"Dumbbell X" variants. */
export function mapExerciseName(name) {
  const n = normName(name);
  if (ALIAS.has(n)) return ALIAS.get(n);
  // tolerate "Incline Bench Press (Dumbbell)" style: drop parentheses -> tokens sorted compare
  const toks = n.split(' ').filter(Boolean).sort().join(' ');
  for (const [k, id] of ALIAS) if (k.split(' ').sort().join(' ') === toks) return id;
  return null;
}

/** Exercise descriptor for either a library id or a custom (unknown) id stored in history. */
export function exInfo(id, fallbackName) {
  if (BY_ID[id]) return BY_ID[id];
  return { id, name: fallbackName || id.replace(/^custom:/, '').replace(/_/g, ' '), custom: true, kind: 'reps', range: [8, 12], sets: 3, inc: 5, start: 20, rest: 60, gen: false, muscles: [], group: 'other', equip: 'other', role: 'custom', aliases: [], zone: 'dumbbells' };
}
