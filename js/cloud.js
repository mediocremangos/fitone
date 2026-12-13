// Cloud sync controller: owns sign-in state, schedules background syncs, retries when offline.
import { SyncEngine } from './sync.js';
import { SupabaseRemote, cloudConfigured, hasSavedSession, AUTH_KEY } from './remote.js';

const RETRY_SEC = [15, 30, 60, 120, 300];

function savedUser(storage) {
  try { const s = JSON.parse(storage.getItem(AUTH_KEY) || 'null'); const u = s && (s.user || (s.currentSession && s.currentSession.user)); return u ? { id: u.id, email: u.email } : null; }
  catch (e) { return null; }
}
const looksOffline = e => (typeof navigator !== 'undefined' && navigator.onLine === false) || /failed to fetch|network|load failed|offline|timed? ?out/i.test(String(e && e.message));

export function createCloud({ getState, apply, onStatus, storage = globalThis.localStorage, now, remote = new SupabaseRemote() }) {
  const engine = new SyncEngine({ remote, getState, apply, storage, now });
  const st = { configured: cloudConfigured(), user: null, phase: 'signed-out', error: null, last: null };
  let debounce = null, retryTimer = null, retryN = 0;
  const status = () => ({ ...st, pending: engine.pending(), lastSyncAt: engine.meta.lastSyncAt });
  const emit = () => { try { onStatus && onStatus(status()); } catch (e) { } };

  async function run() {
    if (!st.user) return null;
    clearTimeout(retryTimer);
    st.phase = 'syncing'; emit();
    try {
      const r = await engine.sync(st.user.id);
      st.phase = 'synced'; st.error = null; st.last = r; retryN = 0; emit();
      return r;
    } catch (e) {
      st.phase = looksOffline(e) ? 'offline' : 'error'; st.error = String((e && e.message) || e);
      if (e && (e.status === 401 || /jwt|refresh token/i.test(st.error))) { st.phase = 'error'; st.error = 'Your sign-in expired. Sign out and sign in again.'; }
      emit();
      retryTimer = setTimeout(run, RETRY_SEC[Math.min(retryN++, RETRY_SEC.length - 1)] * 1000);
      return null;
    }
  }

  return {
    engine, status,
    get signedIn() { return !!st.user; },
    /** On app open: resume a saved sign-in (works offline) and flush anything queued. */
    async start() {
      if (!st.configured || !hasSavedSession(storage)) { emit(); return; }
      let u = null;
      try { u = await remote.getUser(); } catch (e) { }
      st.user = u || savedUser(storage);
      if (st.user) return run();
      emit();
    },
    async signIn(email, password) {
      st.phase = 'signing-in'; st.error = null; emit();
      try { st.user = await remote.signIn(email, password); }
      catch (e) { st.phase = 'signed-out'; st.error = looksOffline(e) ? 'No connection. Try again when you have signal.' : String(e.message || e); emit(); throw e; }
      return run();
    },
    async signOut() {
      clearTimeout(retryTimer); clearTimeout(debounce);
      try { await remote.signOut(); } catch (e) { }
      st.user = null; st.phase = 'signed-out'; st.error = null; emit();
    },
    /** Erase-all on this device: sign out and forget sync bookkeeping (the cloud copy is kept). */
    async forget() { await this.signOut(); engine.reset(); },
    /** Call after every local save: queue changes, then push in the background. */
    changed() {
      if (!st.user) return;
      clearTimeout(debounce);
      debounce = setTimeout(() => { if (engine.scan() > 0) run(); else emit(); }, 1200);
    },
    syncNow: () => run(),
    markDeleted: (kind, obj) => engine.markDeleted(kind, obj),
  };
}
