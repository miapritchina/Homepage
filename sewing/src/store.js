// Saved bodies ("mannequin") and garments.
//
// Everything is kept in this browser's localStorage. If Supabase is configured
// in config.js and the user signs in, the same library is also kept in their
// account and merged across devices (newest edit of each item wins).

const KINDS = { mannequin: 'mannequins', garment: 'garments' };
const key = kind => `toile.lib.${kind}`;
const read = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

const cfg = (window.TOILE_CONFIG || {}).supabase || {};
const listeners = new Set();
let client = null, user = null, status = 'local';

export const store = {
  configured: !!(cfg.url && cfg.anonKey),
  get user() { return user; },
  get status() { return status; },
  onChange(fn) { listeners.add(fn); },

  list(kind) { return read(key(kind), []).slice().sort((a, b) => a.name.localeCompare(b.name)); },
  get(kind, id) { return read(key(kind), []).find(i => i.id === id) || null; },

  /** Save or overwrite an item: { id, name, data }. Returns a note when the cloud copy failed. */
  async save(kind, item) {
    const items = read(key(kind), []).filter(i => i.id !== item.id);
    const row = { id: item.id, name: item.name, data: item.data, updated_at: new Date().toISOString(), synced: false };
    items.push(row);
    if (!write(key(kind), items)) throw new Error('This browser is out of storage space.');
    let note = null;
    if (client && user) {
      const { error } = await client.from(KINDS[kind]).upsert({ id: row.id, name: row.name, data: row.data, updated_at: row.updated_at });
      if (error) note = `Saved on this device, but not to your account: ${error.message}`;
      else { row.synced = true; write(key(kind), items); }
    }
    emit();
    return note;
  },

  async remove(kind, id) {
    const was = read(key(kind), []).find(i => i.id === id);
    write(key(kind), read(key(kind), []).filter(i => i.id !== id));
    if (was && was.synced) write('toile.lib.deleted', [...read('toile.lib.deleted', []), { kind, id }]);
    if (client && user) await flushDeletes();
    emit();
  },

  async init() {
    if (!this.configured) return;
    try {
      await loadScript('vendor/supabase.umd.js');
      client = window.supabase.createClient(cfg.url, cfg.anonKey);
      client.auth.onAuthStateChange((_event, session) => {
        const next = session?.user || null, changed = (next && next.id) !== (user && user.id);
        user = next; status = user ? 'signed-in' : 'signed-out';
        emit();
        if (user && changed) setTimeout(() => this.sync().catch(reportSync), 0);
      });
      const { data } = await client.auth.getSession();
      user = data.session?.user || null; status = user ? 'signed-in' : 'signed-out';
      emit();
    } catch (err) { status = 'error'; emit(); throw err; }
  },

  async signIn(email) {
    const { error } = await client.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
    if (error) throw error;
  },
  async signOut() { await client.auth.signOut(); },

  /** Two-way merge with the account. */
  async sync() {
    if (!client || !user) return;
    await flushDeletes();
    for (const kind of Object.keys(KINDS)) {
      const { data: remote, error } = await client.from(KINDS[kind]).select('id,name,data,updated_at');
      if (error) throw error;
      const local = read(key(kind), []), rById = new Map(remote.map(r => [r.id, r])), out = [], push = [];
      for (const l of local) {
        const r = rById.get(l.id);
        if (!r) { if (!l.synced) { push.push(l); out.push({ ...l, synced: true }); } /* else: deleted on another device */ }
        else if (Date.parse(l.updated_at) > Date.parse(r.updated_at)) { push.push(l); out.push({ ...l, synced: true }); }
        else out.push({ ...r, synced: true });
        rById.delete(l.id);
      }
      for (const r of rById.values()) out.push({ ...r, synced: true });
      if (push.length) {
        const { error: e2 } = await client.from(KINDS[kind]).upsert(push.map(l => ({ id: l.id, name: l.name, data: l.data, updated_at: l.updated_at })));
        if (e2) throw e2;
      }
      write(key(kind), out);
    }
    emit();
  },
};

async function flushDeletes() {
  const gone = read('toile.lib.deleted', []), left = [];
  for (const d of gone) {
    const { error } = await client.from(KINDS[d.kind]).delete().eq('id', d.id);
    if (error) left.push(d);
  }
  write('toile.lib.deleted', left);
}

let reportSync = () => {};
export function onSyncError(fn) { reportSync = fn; }
function emit() { for (const fn of listeners) fn(); }
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.onload = resolve; s.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.appendChild(s);
  });
}

// The document being worked on right now, saved after every change.
export const autosave = {
  load: () => read('toile.doc', null),
  save: doc => write('toile.doc', doc),
};
