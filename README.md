# FitMax

A personal workout PWA (plain HTML/CSS/JS, no build step, data stays in the browser's localStorage).
Program mode (3-day full-body A/B/C rotation + optional cardio day, same-zone supersets, 7:00 warm-up and 3:00 cool-down walks), auto-generator, progression, bodyweight log, Fitbod CSV import, share summary.

Live: https://mediocremangos.github.io/fitone/ — open in Safari on iPhone -> Share -> Add to Home Screen.
The repo and URL stay `/fitone/` so existing installs keep their data. Import history in the installed app: Settings -> Import Fitbod CSV. No data is bundled in this repo.

Optional cloud sync (Settings -> Cloud sync): signing in with an email + password backs workouts, bodyweight and settings up to Supabase,
protected by row-level security so each account only sees its own rows. `js/config.js` holds only the project URL and the public
publishable key. Signed out, the app makes no network calls and works fully offline.
