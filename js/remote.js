// Supabase adapter for FitMax cloud sync. The ~220 KB supabase-js bundle is loaded only when cloud sync is used
// (a saved session or a sign-in), so signed-out / offline use costs nothing extra.
import { CLOUD } from './config.js';
import { TABLES } from './sync.js';

export const AUTH_KEY = 'fitmax.auth';
const PAGE = 1000;
let libPromise = null;

function loadLib() {
  if (globalThis.supabase && globalThis.supabase.createClient) return Promise.resolve(globalThis.supabase);
  if (!libPromise) libPromise = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = new URL('vendor/supabase.js', import.meta.url).href;
    s.onload = () => (globalThis.supabase && globalThis.supabase.createClient ? res(globalThis.supabase) : rej(new Error('supabase-js did not load')));
    s.onerror = () => { libPromise = null; rej(new Error('Could not load the sync library (offline?)')); };
    document.head.appendChild(s);
  });
  return libPromise;
}
function wrap(error) { const e = new Error(error.message || String(error)); e.code = error.code; e.status = error.status; return e; }

export const cloudConfigured = () => !!(CLOUD.supabaseUrl && CLOUD.supabaseKey);
/** True if a sign-in was saved on this device (checked without loading the library). */
export function hasSavedSession(storage = globalThis.localStorage) {
  try { return !!(storage && storage.getItem(AUTH_KEY)); } catch (e) { return false; }
}

export class SupabaseRemote {
  async init() {
    if (this.client) return this;
    const lib = await loadLib();
    this.client = lib.createClient(CLOUD.supabaseUrl, CLOUD.supabaseKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: AUTH_KEY },
    });
    return this;
  }
  async getUser() {
    await this.init();
    const { data } = await this.client.auth.getSession();
    const u = data && data.session && data.session.user;
    return u ? { id: u.id, email: u.email } : null;
  }
  async signIn(email, password) {
    await this.init();
    const { data, error } = await this.client.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw wrap(error);
    return { id: data.user.id, email: data.user.email };
  }
  async signOut() { if (!this.client) await this.init(); await this.client.auth.signOut({ scope: 'local' }).catch(() => { }); }

  async upsert(table, rows) {
    if (!rows.length) return [];
    const conflict = table === TABLES.s ? 'user_id' : 'user_id,id';
    const { data, error } = await this.client.from(table).upsert(rows, { onConflict: conflict }).select(table === TABLES.s ? 'user_id' : 'id');
    if (error) throw wrap(error);
    return data || [];
  }
  async pullSince(table, since) {
    const out = [];
    for (let from = 0; ; from += PAGE) {
      let q = this.client.from(table).select('*').order('synced_at', { ascending: true });
      if (table !== TABLES.s) q = q.order('id', { ascending: true });
      if (since) q = q.gte('synced_at', since);
      const { data, error } = await q.range(from, from + PAGE - 1);
      if (error) throw wrap(error);
      out.push(...data);
      if (data.length < PAGE) break;
    }
    return out;
  }
  async fetchByIds(table, ids) {
    const out = [];
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await this.client.from(table).select('*').in('id', ids.slice(i, i + 200));
      if (error) throw wrap(error);
      out.push(...data);
    }
    return out;
  }
}
